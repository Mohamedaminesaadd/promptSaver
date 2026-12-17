"""First-run vault content (PROJECT_SPECIFICATION.md §6): the starter folder structure and
six templates. Created only in an empty vault; an existing vault is imported as it is."""

from __future__ import annotations

from dataclasses import dataclass

from app.services.access import VaultAccess
from app.services.vault import files, notes
from app.services.vault.context import VaultRuntime
from app.services.vault.reconcile import ReconcileStats, reconcile_all
from app.vault.path import VaultPath

STARTER_FOLDERS: tuple[str, ...] = (
    "General",
    "Programming",
    "Programming/Python",
    "Programming/C++",
    "Programming/Rust",
    "AI",
    "Cybersecurity",
    "DevOps",
    "Prompts",
    "Projects",
    "Collections",
    "Templates",
    "Attachments",
)


@dataclass(frozen=True)
class StarterTemplate:
    name: str
    note_type: str
    tags: tuple[str, ...]
    body: str

    def text(self) -> str:
        tags = ", ".join(self.tags)
        return f"---\ntype: template\nnote_type: {self.note_type}\ntags: [{tags}]\n---\n{self.body}"


STARTER_TEMPLATES: tuple[StarterTemplate, ...] = (
    StarterTemplate(
        "Technical documentation",
        "note",
        ("documentation",),
        "# {{title}}\n\n"
        "## Overview\n\nWhat this is and who it is for.\n\n"
        "## Requirements\n\n- \n\n"
        "## Setup\n\n```bash\n\n```\n\n"
        "## Usage\n\n"
        "## Configuration\n\n| Setting | Default | Description |\n|---|---|---|\n|  |  |  |\n\n"
        "## Troubleshooting\n\n"
        "## References\n\n- \n",
    ),
    StarterTemplate(
        "Meeting notes",
        "note",
        ("meeting",),
        "# {{title}}\n\n"
        "**Date:** {{date}} {{time}}\n\n"
        "## Attendees\n\n- \n\n"
        "## Agenda\n\n1. \n\n"
        "## Notes\n\n"
        "## Decisions\n\n- \n\n"
        "## Action items\n\n- [ ] \n",
    ),
    StarterTemplate(
        "Programming note",
        "note",
        ("programming",),
        "# {{title}}\n\n"
        "## Concept\n\nExplain the idea in one paragraph.\n\n"
        "## Example\n\n```python\n\n```\n\n"
        "## How it works\n\n"
        "## Pitfalls\n\n- \n\n"
        "## Related\n\n- \n",
    ),
    StarterTemplate(
        "Project documentation",
        "project",
        ("project",),
        "# {{title}}\n\n"
        "## Goal\n\n"
        "## Scope\n\n- In scope:\n- Out of scope:\n\n"
        "## Milestones\n\n- [ ] \n\n"
        "## Architecture\n\n"
        "## Decisions log\n\n| Date | Decision | Reason |\n|---|---|---|\n| {{date}} |  |  |\n\n"
        "## Links\n\n- \n",
    ),
    StarterTemplate(
        "Prompt template",
        "prompt",
        ("prompt",),
        "# {{title}}\n\n"
        "## Purpose\n\nWhat this prompt is for and when to use it.\n\n"
        "## Prompt\n\n"
        "```text\n"
        "You are an expert in {{topic}}.\n\n"
        "Task: {{task}}\n\n"
        "Constraints:\n- \n"
        "```\n\n"
        "## Variables\n\n- `topic`: \n- `task`: \n\n"
        "## Example output\n\n"
        "## Notes\n",
    ),
    StarterTemplate(
        "Learning note",
        "note",
        ("learning",),
        "# {{title}}\n\n"
        "## Key ideas\n\n- \n\n"
        "## Details\n\n"
        "## Questions\n\n- \n\n"
        "## Summary in my own words\n\n"
        "## Sources\n\n- \n",
    ),
)


async def initialize_vault(
    runtime: VaultRuntime, access: VaultAccess, *, starter_content: bool
) -> ReconcileStats | None:
    """An empty vault gets the starter folders and templates (origin `system`); a vault
    that already has files is indexed as it is (origin `import`)."""
    async with runtime.write(access) as ctx:
        walk = await ctx.io(ctx.storage.walk)
        if walk.files or walk.folders:
            with ctx.acting_as("import"):
                return await reconcile_all(ctx)
        if not starter_content:
            return None
        with ctx.acting_as("system"):
            for folder in STARTER_FOLDERS:
                await files.create_folder(ctx, VaultPath.parse(folder))
            for template in STARTER_TEMPLATES:
                await notes.create_note(
                    ctx,
                    note_id=None,
                    path=VaultPath.parse(f"Templates/{template.name}.md"),
                    content=template.text(),
                    title=None,
                    frontmatter=None,
                    template=None,
                    rename_on_conflict=False,
                )
    return None
