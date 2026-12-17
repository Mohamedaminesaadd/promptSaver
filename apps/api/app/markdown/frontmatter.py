"""YAML frontmatter: splitting, round-trip parsing and minimal edits (spec §6.3).

PromptOS never reformats a user's YAML. Parsing uses ruamel.yaml in round-trip mode. An
edit replaces only the lines of the keys it changes (the key line and its indented
continuation); every other byte, including comments, quoting, key order and line endings,
stays as it was. New values are rendered by ruamel with the indentation style the document
already uses. The result is parsed again and compared with the intended data; if a block
could not be isolated safely, the edit falls back to a whole round-trip dump, which
ruamel keeps as close to the original as it can.
"""

from __future__ import annotations

import io
import math
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from ruamel.yaml import YAML
from ruamel.yaml.comments import CommentedMap, CommentedSeq
from ruamel.yaml.error import MarkedYAMLError, YAMLError
from ruamel.yaml.scalarstring import DoubleQuotedScalarString, SingleQuotedScalarString

MAX_FRONTMATTER_CHARS = 256 * 1024
_MAX_NODES = 20_000

_KEY_LINE = re.compile(
    r"""^(?P<key>"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'"""
    r"""|[^\s#'"\-?:,\[\]{}&*!|>%@`][^:#]*?)[ \t]*:(?=[ \t]|\r?\n|$)"""
)
_SEQUENCE_ITEM = re.compile(r"^( *)- ")


class FrontmatterEditError(ValueError):
    """The frontmatter cannot be edited (invalid YAML or not a mapping)."""


@dataclass(frozen=True)
class FrontmatterSpan:
    yaml: str  # text between the fences
    yaml_start: int
    yaml_end: int
    body_start: int  # offset just after the closing fence line
    newline: str


@dataclass(frozen=True)
class Frontmatter:
    present: bool
    data: dict[str, Any]  # JSON-safe values
    error: str | None = None


def detect_newline(text: str) -> str:
    return "\r\n" if "\r\n" in text else "\n"


def split_frontmatter(text: str) -> FrontmatterSpan | None:
    """Locate a `---` fenced block at offset 0 (the caller removes any BOM)."""
    if not text.startswith("---"):
        return None
    first_end = text.find("\n")
    if first_end == -1 or text[:first_end].rstrip("\r").rstrip() != "---":
        return None
    newline = "\r\n" if text[first_end - 1 : first_end] == "\r" else "\n"
    yaml_start = first_end + 1
    position = yaml_start
    length = len(text)
    while position <= length:
        line_end = text.find("\n", position)
        stop = length if line_end == -1 else line_end
        if text[position:stop].rstrip("\r").rstrip() in {"---", "..."}:
            body_start = length if line_end == -1 else line_end + 1
            return FrontmatterSpan(
                text[yaml_start:position], yaml_start, position, body_start, newline
            )
        if line_end == -1:
            break
        position = line_end + 1
    return None


def _yaml(*, offset: int = 2) -> YAML:
    yaml = YAML(typ="rt")
    yaml.preserve_quotes = True
    yaml.width = 4096
    yaml.allow_unicode = True
    yaml.indent(mapping=2, sequence=offset + 2, offset=offset)
    return yaml


def format_timestamp(value: datetime) -> str:
    moment = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    if moment.microsecond:
        return moment.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


class _Budget:
    def __init__(self) -> None:
        self.nodes = 0

    def spend(self) -> None:
        self.nodes += 1
        if self.nodes > _MAX_NODES:
            raise FrontmatterEditError("Frontmatter is too complex")


def to_plain(value: Any, budget: _Budget | None = None) -> Any:
    """Convert ruamel values to JSON-safe Python values."""
    budget = budget or _Budget()
    budget.spend()
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, datetime):
        return format_timestamp(value)
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, int):
        return int(value)
    if isinstance(value, float):
        return float(value) if math.isfinite(value) else str(value)
    if isinstance(value, str):
        return str(value)
    if isinstance(value, Mapping):
        return {str(key): to_plain(item, budget) for key, item in value.items()}
    if isinstance(value, list | tuple | set):
        return [to_plain(item, budget) for item in value]
    return str(value)


def _load(raw: str) -> CommentedMap:
    if len(raw) > MAX_FRONTMATTER_CHARS:
        raise FrontmatterEditError("Frontmatter is larger than 256 KB")
    try:
        loaded = _yaml().load(raw)
    except MarkedYAMLError as exc:
        mark = exc.problem_mark
        where = f" at line {mark.line + 2}" if mark is not None else ""
        problem = (exc.problem or "invalid YAML").strip()
        raise FrontmatterEditError(f"Invalid YAML{where}: {problem}") from None
    except YAMLError:
        raise FrontmatterEditError("Invalid YAML") from None
    if loaded is None:
        return CommentedMap()
    if not isinstance(loaded, CommentedMap):
        raise FrontmatterEditError("Frontmatter must be a mapping of keys to values")
    return loaded


def parse_frontmatter(text: str) -> tuple[Frontmatter, FrontmatterSpan | None]:
    span = split_frontmatter(text)
    if span is None:
        return Frontmatter(present=False, data={}), None
    try:
        mapping = _load(span.yaml)
        data = to_plain(mapping)
    except FrontmatterEditError as exc:
        return Frontmatter(present=True, data={}, error=str(exc)), span
    return Frontmatter(present=True, data=data), span


# --- editing -----------------------------------------------------------------------------


@dataclass
class _Block:
    key: str | None  # unquoted key, None for leading comments
    key_text: str  # as written
    start: int
    end: int  # exclusive line index


def _unquote_key(text: str) -> str:
    if text.startswith('"') and text.endswith('"'):
        return bytes(text[1:-1], "utf-8").decode("unicode_escape", errors="strict")
    if text.startswith("'") and text.endswith("'"):
        return text[1:-1].replace("''", "'")
    return text


def _is_continuation(line: str) -> bool:
    return line[:1] in {" ", "\t"} or line.startswith("- ") or line.rstrip("\r\n") == "-"


def _blocks(lines: list[str]) -> list[_Block]:
    blocks: list[_Block] = []
    current: _Block | None = None
    index = 0
    while index < len(lines):
        line = lines[index]
        match = _KEY_LINE.match(line)
        stripped = line.strip()
        if match and not line[:1].isspace():
            if current:
                blocks.append(current)
            key_text = match.group("key")
            current = _Block(_unquote_key(key_text), key_text, index, index + 1)
        elif current is not None and current.key is not None and _is_continuation(line):
            current.end = index + 1
        elif current is not None and current.key is not None and not stripped:
            # A blank line belongs to the block only when indented content follows it.
            following = next((item for item in lines[index + 1 :] if item.strip()), "")
            if following and _is_continuation(following):
                current.end = index + 1
            else:
                blocks.append(current)
                current = _Block(None, "", index, index + 1)
        else:
            if current is None or current.key is not None:
                if current:
                    blocks.append(current)
                current = _Block(None, "", index, index + 1)
            else:
                current.end = index + 1
        index += 1
    if current:
        blocks.append(current)
    return blocks


def _sequence_offset(lines: list[str]) -> int:
    for index, line in enumerate(lines[:-1]):
        if _KEY_LINE.match(line) and line.rstrip().endswith(":"):
            match = _SEQUENCE_ITEM.match(lines[index + 1])
            if match:
                return len(match.group(1))
    return 2


def _style_of(lines: list[str]) -> str:
    """'flow', 'block', 'double', 'single' or 'plain' for an existing key block."""
    first = lines[0]
    value = first.split(":", 1)[1].strip() if ":" in first else ""
    if value.startswith("["):
        return "flow"
    if not value and len(lines) > 1 and _SEQUENCE_ITEM.match(lines[1].lstrip("\t")):
        return "block"
    if value.startswith('"'):
        return "double"
    if value.startswith("'"):
        return "single"
    return "plain"


def _styled(value: Any, style: str) -> Any:
    if isinstance(value, str) and style == "double":
        return DoubleQuotedScalarString(value)
    if isinstance(value, str) and style == "single":
        return SingleQuotedScalarString(value)
    if isinstance(value, list):
        sequence = CommentedSeq(value)
        if style == "flow":
            sequence.fa.set_flow_style()
        return sequence
    return value


def _render_key(
    key: str, key_text: str, value: Any, *, style: str, offset: int, newline: str
) -> list[str]:
    if isinstance(value, datetime):
        rendered = f"{key_text}: {format_timestamp(value)}\n"
    elif value is None:
        rendered = f"{key_text}:\n"
    else:
        buffer = io.StringIO()
        _yaml(offset=offset).dump({key: _styled(value, style)}, buffer)
        rendered = buffer.getvalue()
        plain_key = _render_plain_key(key, offset)
        if rendered.startswith(plain_key):
            rendered = key_text + rendered[len(plain_key) :]
    lines = rendered.splitlines(keepends=False)
    return [line + newline for line in lines]


def _render_plain_key(key: str, offset: int) -> str:
    buffer = io.StringIO()
    _yaml(offset=offset).dump({key: None}, buffer)
    return buffer.getvalue().split(":", 1)[0] if buffer.getvalue() else key


def _expected(
    original: Mapping[str, Any], values: Mapping[str, Any], remove: Iterable[str]
) -> dict[str, Any]:
    expected = dict(to_plain(original))
    for key in remove:
        expected.pop(key, None)
    for key, value in values.items():
        expected[key] = to_plain(value)
    return expected


def _full_dump(
    mapping: CommentedMap,
    values: Mapping[str, Any],
    remove: Iterable[str],
    offset: int,
    newline: str,
) -> str:
    for key in remove:
        mapping.pop(key, None)
    for key, value in values.items():
        mapping[key] = format_timestamp(value) if isinstance(value, datetime) else value
    buffer = io.StringIO()
    _yaml(offset=offset).dump(mapping, buffer)
    text = buffer.getvalue()
    return text.replace("\n", newline) if newline != "\n" else text


def new_frontmatter(values: Mapping[str, Any], newline: str = "\n") -> str:
    lines: list[str] = []
    for key, value in values.items():
        lines.extend(
            _render_key(
                key, _render_plain_key(key, 2), value, style="block", offset=2, newline=newline
            )
        )
    return f"---{newline}{''.join(lines)}---{newline}"


def set_values(
    text: str,
    values: Mapping[str, Any],
    *,
    remove: Iterable[str] = (),
    first_keys: Iterable[str] = ("id",),
) -> str:
    """Set or remove top-level frontmatter keys in a document (without BOM).

    Creates a frontmatter block when the document has none. Raises FrontmatterEditError
    when the existing frontmatter is not valid YAML: invalid YAML is never rewritten.
    """
    remove = [key for key in remove if key not in values]
    span = split_frontmatter(text)
    if span is None:
        if not values:
            return text
        return new_frontmatter(values, detect_newline(text)) + text
    original = _load(span.yaml)
    newline = span.newline
    lines = span.yaml.splitlines(keepends=True)
    if lines and not lines[-1].endswith("\n"):
        lines[-1] += newline
    offset = _sequence_offset(lines)
    blocks = _blocks(lines)
    by_key = {block.key: block for block in blocks if block.key is not None}
    leading = [key for key in first_keys if key in values and key not in by_key]
    replaced: dict[int, list[str]] = {}
    for block in blocks:
        if block.key is None:
            continue
        if block.key in remove:
            replaced[block.start] = []
        elif block.key in values:
            replaced[block.start] = _render_key(
                block.key,
                block.key_text,
                values[block.key],
                style=_style_of(lines[block.start : block.end]),
                offset=offset,
                newline=newline,
            )
    output: list[str] = []
    for key in leading:
        output.extend(
            _render_key(
                key,
                _render_plain_key(key, offset),
                values[key],
                style="block",
                offset=offset,
                newline=newline,
            )
        )
    for block in blocks:
        output.extend(replaced.get(block.start, lines[block.start : block.end]))
    for key, value in values.items():
        if key not in by_key and key not in leading:
            output.extend(
                _render_key(
                    key,
                    _render_plain_key(key, offset),
                    value,
                    style="block",
                    offset=offset,
                    newline=newline,
                )
            )
    yaml_text = "".join(output)
    expected = _expected(original, values, remove)
    try:
        produced = to_plain(_load(yaml_text))
    except FrontmatterEditError:
        produced = None
    if produced != expected:
        yaml_text = _full_dump(original, values, remove, offset, newline)
        if to_plain(_load(yaml_text)) != expected:
            raise FrontmatterEditError("The frontmatter could not be updated safely")
    return text[: span.yaml_start] + yaml_text + text[span.yaml_end :]


def timestamp_value(value: Any) -> datetime | None:
    """A frontmatter `created`/`updated` value as an aware datetime, if it is one."""
    if isinstance(value, datetime):
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=UTC)
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)
    return None


__all__ = [
    "MAX_FRONTMATTER_CHARS",
    "Frontmatter",
    "FrontmatterEditError",
    "FrontmatterSpan",
    "detect_newline",
    "format_timestamp",
    "new_frontmatter",
    "parse_frontmatter",
    "set_values",
    "split_frontmatter",
    "timestamp_value",
    "to_plain",
]
