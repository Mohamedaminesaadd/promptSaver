"""Prompt library (API_DESIGN.md §5.9, PROJECT_SPECIFICATION.md §6.7).

Reads use the vault index and the note file; rendering is pure (`app.markdown.prompts`)
and never calls an AI provider. Usage (copy, export) is recorded in `prompt_executions`;
the `.md` file is never modified to keep statistics.
"""

from __future__ import annotations

import uuid
from typing import Any

from app.core.cursor import decode_cursor, encode_cursor
from app.core.exceptions import BadRequestError, NotFoundError
from app.core.ids import uuid7
from app.markdown import prompts
from app.models import Note as NoteRow
from app.repositories.prompt_repository import (
    PROMPT_TYPE,
    PromptFilter,
    PromptRepository,
    UsageStats,
)
from app.repositories.workspace_repository import WorkspaceRepository
from app.schemas.prompts import (
    FacetCount,
    InvalidValue,
    PromptDetail,
    PromptFacets,
    PromptList,
    PromptStats,
    PromptSummary,
    PromptUsageRequest,
    PromptVariable,
    RenderPromptResponse,
)
from app.schemas.vault import Note
from app.services.access import VaultAccess
from app.services.vault.context import ReadContext, VaultRuntime
from app.services.vault.presenters import note_detail, summaries
from app.services.vault.service import page_size

SORTS = ("-last_used", "-uses", "title", "-updated_at")
MAX_STORED_VALUE = 2_000


def _string(frontmatter: dict[str, Any], key: str) -> str | None:
    value = frontmatter.get(key)
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def stats_out(stats: UsageStats) -> PromptStats:
    return PromptStats(
        uses=stats.uses,
        copies=stats.copies,
        exports=stats.exports,
        executions=stats.executions,
        last_used_at=stats.last_used_at,
    )


def parse_note_prompt(note: Note) -> prompts.ParsedPrompt:
    """The prompt part of a note read from its file."""
    frontmatter = note.frontmatter if note.frontmatter_error is None else {}
    return prompts.parse_prompt(note.content[note.body_offset :], frontmatter)


def _variable_out(variable: prompts.PromptVariable) -> PromptVariable:
    return PromptVariable(
        name=variable.name,
        type=variable.type,
        default=variable.default,
        description=variable.description,
        required=variable.required,
        options=list(variable.options),
    )


class PromptService:
    def __init__(self, runtime: VaultRuntime) -> None:
        self._runtime = runtime

    async def _prompt_row(self, ctx: ReadContext, note_id: uuid.UUID) -> NoteRow:
        note = await ctx.index.get_note(ctx.vault.id, note_id)
        if note is None or note.type != PROMPT_TYPE:
            raise NotFoundError("The prompt does not exist")
        return note

    async def list_prompts(
        self,
        access: VaultAccess,
        filters: PromptFilter,
        *,
        sort: str,
        cursor: str | None,
        limit: int | None,
    ) -> PromptList:
        if sort not in SORTS:
            raise BadRequestError(f"sort must be one of: {', '.join(SORTS)}")
        size = page_size(limit)
        offset = 0
        payload = decode_cursor(cursor, kind="prompts")
        if payload is not None:
            offset = payload.get("o", 0)
            if payload.get("s") != sort or not isinstance(offset, int) or offset < 0:
                raise BadRequestError("The cursor is not valid for this listing")
        async with self._runtime.read(access) as ctx:
            rows = await PromptRepository(ctx.session).list_prompts(
                ctx.vault.id, filters, sort=sort, offset=offset, limit=size + 1
            )
            page = rows[:size]
            notes = await summaries(ctx.index, [row for row, _ in page])
        items = [
            PromptSummary(
                note=item,
                description=_string(row.frontmatter, "description"),
                category=_string(row.frontmatter, "category"),
                model=_string(row.frontmatter, "model"),
                stats=stats_out(stats),
            )
            for item, (row, stats) in zip(notes, page, strict=True)
        ]
        next_cursor = (
            encode_cursor({"k": "prompts", "s": sort, "o": offset + size})
            if len(rows) > size
            else None
        )
        return PromptList(items=items, next_cursor=next_cursor)

    async def facets(self, access: VaultAccess) -> PromptFacets:
        async with self._runtime.read(access) as ctx:
            categories, tags, models, total = await PromptRepository(ctx.session).facets(
                ctx.vault.id
            )
        return PromptFacets(
            categories=[FacetCount(name=n, count=c) for n, c in categories],
            tags=[FacetCount(name=n, count=c) for n, c in tags],
            models=[FacetCount(name=n, count=c) for n, c in models],
            total=total,
        )

    async def get_prompt(self, access: VaultAccess, note_id: uuid.UUID) -> PromptDetail:
        async with self._runtime.read(access) as ctx:
            row = await self._prompt_row(ctx, note_id)
            note = await note_detail(ctx, row)
            stats = await PromptRepository(ctx.session).usage_for(ctx.vault.id, note_id)
        parsed = parse_note_prompt(note)
        frontmatter = note.frontmatter
        warnings = list(parsed.warnings)
        if note.frontmatter_error is not None:
            warnings.insert(0, "The frontmatter is not valid YAML; variable settings are ignored.")
        return PromptDetail(
            note=note,
            description=_string(frontmatter, "description"),
            category=_string(frontmatter, "category"),
            model=_string(frontmatter, "model"),
            prompt_text=parsed.text,
            from_block=parsed.from_block,
            variables=[_variable_out(variable) for variable in parsed.variables],
            warnings=warnings,
            stats=stats_out(stats),
        )

    async def render(
        self, access: VaultAccess, note_id: uuid.UUID, values: dict[str, str | None]
    ) -> RenderPromptResponse:
        """Substitute variables in the current file's prompt. No AI call, no side effect."""
        async with self._runtime.read(access) as ctx:
            row = await self._prompt_row(ctx, note_id)
            note = await note_detail(ctx, row)
        parsed = parse_note_prompt(note)
        result = prompts.render_prompt(parsed.text, parsed.variables, values)
        required = {variable.name for variable in parsed.variables if variable.required}
        return RenderPromptResponse(
            rendered=result.rendered,
            missing=list(result.missing),
            missing_required=[name for name in result.missing if name in required],
            invalid=[InvalidValue(name=item.name, message=item.message) for item in result.invalid],
            revision=note.revision,
        )

    async def record_usage(
        self, access: VaultAccess, note_id: uuid.UUID, request: PromptUsageRequest
    ) -> PromptStats:
        """Record a copy or an export in PostgreSQL and return the new totals."""
        variables = None
        if request.variables:
            variables = {
                name[:200]: (value[:MAX_STORED_VALUE] if isinstance(value, str) else None)
                for name, value in request.variables.items()
            }
        async with self._runtime.read(access) as ctx:
            row = await self._prompt_row(ctx, note_id)
            repo = PromptRepository(ctx.session)
            repo.add_execution(
                execution_id=uuid7(),
                vault_id=ctx.vault.id,
                note_id=note_id,
                revision=request.revision or row.revision,
                user_id=access.actor.user_id,
                action=request.action,
                variables=variables,
            )
            WorkspaceRepository(ctx.session).add_event(
                vault_id=ctx.vault.id,
                user_id=access.actor.user_id,
                event_type="prompt.copied" if request.action == "copy" else "prompt.exported",
                entity_type="note",
                entity_id=note_id,
                device_id=access.actor.device_id,
            )
            await ctx.session.commit()
            stats = await repo.usage_for(ctx.vault.id, note_id)
        return stats_out(stats)


__all__ = ["PromptFilter", "PromptService", "parse_note_prompt"]
