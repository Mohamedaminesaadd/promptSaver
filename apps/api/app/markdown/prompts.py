"""Prompt documents (PROJECT_SPECIFICATION.md §6.7): pure parsing and rendering.

- Variables are written `{{name}}` (optional spaces inside the braces), with names that
  match `[A-Za-z_][A-Za-z0-9_]*`. Anything else between braces is plain text.
- A literal `{{` is written `\\{{`; rendering drops the backslash.
- The prompt is the whole body, unless the body has a fenced block whose info string is
  `prompt`: then only the first such block is the prompt and the rest is documentation.
- Optional metadata in the frontmatter `variables:` list adds `type` (`text`, `multiline`,
  `number`, `select`), `default`, `description`, `required` and `options`. Variables are
  always discovered from the prompt text; metadata for a name the text does not use is
  reported as a warning.

The browser has the same functions (`apps/web/src/features/prompts/lib/variables.ts`);
both are tested against `packages/markdown-spec/fixtures/prompts`.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal

VariableType = Literal["text", "multiline", "number", "select"]
VARIABLE_TYPES: tuple[VariableType, ...] = ("text", "multiline", "number", "select")

NAME_PATTERN = r"[A-Za-z_][A-Za-z0-9_]*"
_NAME = re.compile(rf"{NAME_PATTERN}\Z")
# One pass over the text: an escaped `\{{` or a `{{ name }}` placeholder.
_TOKEN = re.compile(rf"(?P<escape>\\\{{\{{)|\{{\{{[ \t]*(?P<name>{NAME_PATTERN})[ \t]*\}}\}}")
_FENCE_OPEN = re.compile(r"^(?P<indent> {0,3})(?P<fence>`{3,}|~{3,})[ \t]*(?P<info>[^\n]*?)[ \t]*$")
_NUMBER = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\Z")

MAX_OPTIONS = 200
MAX_TEXT = 10_000


@dataclass(frozen=True)
class PromptVariable:
    name: str
    type: VariableType = "text"
    default: str | None = None
    description: str | None = None
    required: bool = False
    options: tuple[str, ...] = ()


@dataclass(frozen=True)
class PromptText:
    text: str
    from_block: bool


@dataclass(frozen=True)
class ParsedPrompt:
    text: str
    from_block: bool
    variables: tuple[PromptVariable, ...]
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class InvalidValue:
    name: str
    message: str


@dataclass(frozen=True)
class RenderResult:
    rendered: str
    missing: tuple[str, ...]
    invalid: tuple[InvalidValue, ...] = field(default_factory=tuple)


def prompt_text(body: str) -> PromptText:
    """The prompt part of a note body: the first ```prompt block, or the whole body."""
    lines = body.split("\n")
    for index, line in enumerate(lines):
        match = _FENCE_OPEN.match(line.rstrip("\r"))
        if not match:
            continue
        fence = match.group("fence")
        info = match.group("info")
        if fence[0] == "`" and "`" in info:
            continue  # not a fence opener (CommonMark: backticks in a backtick info string)
        if info.split(maxsplit=1)[0:1] != ["prompt"]:
            continue
        indent = len(match.group("indent"))
        content: list[str] = []
        for inner in lines[index + 1 :]:
            stripped = inner.rstrip("\r")
            closing = stripped.lstrip(" ")
            if (
                len(stripped) - len(closing) <= 3
                and closing.startswith(fence[0] * len(fence))
                and not closing.strip(fence[0]).strip()
            ):
                break
            content.append(_dedent(inner, indent))
        return PromptText("\n".join(content), from_block=True)
    return PromptText(body, from_block=False)


def _dedent(line: str, indent: int) -> str:
    removable = len(line) - len(line.lstrip(" "))
    return line[min(indent, removable) :]


def discover_variables(text: str) -> list[str]:
    """Variable names in order of first appearance; escaped `\\{{` is never a variable."""
    names: list[str] = []
    for match in _TOKEN.finditer(text):
        name = match.group("name")
        if name and name not in names:
            names.append(name)
    return names


def _scalar(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if math.isfinite(value) and value.is_integer():
            return str(int(value))
        return repr(value)
    if isinstance(value, str):
        return value[:MAX_TEXT]
    return None


def variable_metadata(raw: Any) -> tuple[dict[str, PromptVariable], list[str]]:
    """Validated entries of the frontmatter `variables:` list, keyed by name."""
    warnings: list[str] = []
    found: dict[str, PromptVariable] = {}
    if raw is None:
        return found, warnings
    if not isinstance(raw, list):
        return found, ["`variables` must be a list of variable definitions."]
    for position, entry in enumerate(raw, start=1):
        if not isinstance(entry, Mapping):
            warnings.append(f"Variable #{position} is not a mapping and is ignored.")
            continue
        name = entry.get("name")
        if not isinstance(name, str) or not _NAME.match(name):
            warnings.append(f"Variable #{position} has an invalid name and is ignored.")
            continue
        if name in found:
            warnings.append(f"Variable `{name}` is defined more than once; the first is used.")
            continue
        kind = entry.get("type", "text")
        if kind not in VARIABLE_TYPES:
            warnings.append(f"Variable `{name}` has an unknown type; `text` is used.")
            kind = "text"
        options: tuple[str, ...] = ()
        raw_options = entry.get("options")
        if raw_options is not None:
            if isinstance(raw_options, list):
                options = tuple(
                    option
                    for option in (_scalar(item) for item in raw_options[:MAX_OPTIONS])
                    if option is not None
                )
            else:
                warnings.append(f"Variable `{name}`: `options` must be a list.")
        if kind == "select" and not options:
            warnings.append(f"Variable `{name}` is a select without options; `text` is used.")
            kind = "text"
        default = _scalar(entry.get("default"))
        if default is not None and kind == "number" and not _NUMBER.match(default.strip()):
            warnings.append(f"Variable `{name}`: the default is not a number and is ignored.")
            default = None
        if default is not None and kind == "select" and default not in options:
            warnings.append(f"Variable `{name}`: the default is not one of the options.")
            default = None
        description = entry.get("description")
        required = entry.get("required", False)
        found[name] = PromptVariable(
            name=name,
            type=kind,
            default=default,
            description=description[:MAX_TEXT] if isinstance(description, str) else None,
            required=required is True,
            options=options,
        )
    return found, warnings


def parse_prompt(body: str, frontmatter: Mapping[str, Any]) -> ParsedPrompt:
    part = prompt_text(body)
    metadata, warnings = variable_metadata(frontmatter.get("variables"))
    names = discover_variables(part.text)
    variables = tuple(metadata.get(name, PromptVariable(name=name)) for name in names)
    unused = [name for name in metadata if name not in names]
    warnings.extend(f"Variable `{name}` is defined but not used in the prompt." for name in unused)
    return ParsedPrompt(part.text, part.from_block, variables, tuple(warnings))


def _check(variable: PromptVariable, value: str) -> str | None:
    if variable.type == "number" and not _NUMBER.match(value.strip()):
        return "Enter a number."
    if variable.type == "select" and value not in variable.options:
        return "Choose one of the options."
    return None


def render_prompt(
    text: str, variables: tuple[PromptVariable, ...], values: Mapping[str, str | None]
) -> RenderResult:
    """Substitute values (or defaults). A variable without either keeps its placeholder,
    exactly as written, and is listed in `missing`; values of the wrong kind are listed
    in `invalid` and are not substituted either."""
    resolved: dict[str, str] = {}
    missing: list[str] = []
    invalid: list[InvalidValue] = []
    for variable in variables:
        given = values.get(variable.name)
        value = given if given not in (None, "") else variable.default
        if value is None:
            missing.append(variable.name)
            continue
        problem = _check(variable, value)
        if problem:
            invalid.append(InvalidValue(variable.name, problem))
            continue
        resolved[variable.name] = value

    def replace(match: re.Match[str]) -> str:
        if match.group("escape"):
            return "{{"
        return resolved.get(match.group("name"), match.group(0))

    return RenderResult(_TOKEN.sub(replace, text), tuple(missing), tuple(invalid))


__all__ = [
    "NAME_PATTERN",
    "VARIABLE_TYPES",
    "InvalidValue",
    "ParsedPrompt",
    "PromptText",
    "PromptVariable",
    "RenderResult",
    "VariableType",
    "discover_variables",
    "parse_prompt",
    "prompt_text",
    "render_prompt",
    "variable_metadata",
]
