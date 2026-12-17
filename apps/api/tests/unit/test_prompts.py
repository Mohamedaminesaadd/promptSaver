"""Prompt parsing and rendering (`app.markdown.prompts`, PROJECT_SPECIFICATION.md §6.7).

The fixtures in packages/markdown-spec/fixtures/prompts are shared with the browser
(`apps/web/src/features/prompts/lib/variables.test.ts`). Regenerate the expected values
after a deliberate change with `UPDATE_PROMPT_FIXTURES=1 pytest tests/unit/test_prompts.py`,
then review the diff.
"""

from __future__ import annotations

import json
import os
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pytest

from app.core.config import PROJECT_ROOT
from app.markdown.parser import decode_note, parse_note
from app.markdown.prompts import (
    PromptVariable,
    discover_variables,
    parse_prompt,
    prompt_text,
    render_prompt,
    variable_metadata,
)

FIXTURES = PROJECT_ROOT / "packages" / "markdown-spec" / "fixtures" / "prompts"
UPDATE = os.environ.get("UPDATE_PROMPT_FIXTURES") == "1"


def _plain(value: Any) -> Any:
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_plain(v) for v in value]
    return value


def _variable(variable: PromptVariable) -> dict[str, Any]:
    return {
        "name": variable.name,
        "type": variable.type,
        "default": variable.default,
        "description": variable.description,
        "required": variable.required,
        "options": list(variable.options),
    }


def prompt_view(path: Path, cases: list[dict[str, Any]]) -> dict[str, Any]:
    text, _ = decode_note(path.read_bytes())
    note = parse_note(text, basename=path.stem, folder="Prompts")
    body = text[note.body_offset :]
    parsed = parse_prompt(body, note.frontmatter)
    rendered = []
    for case in cases:
        result = render_prompt(parsed.text, parsed.variables, case["values"])
        rendered.append(
            {
                "values": case["values"],
                "rendered": result.rendered,
                "missing": list(result.missing),
                "invalid": [item.name for item in result.invalid],
            }
        )
    return {
        "body": body,
        "frontmatter_variables": _plain(note.frontmatter.get("variables")),
        "prompt_text": parsed.text,
        "from_block": parsed.from_block,
        "variables": [_variable(variable) for variable in parsed.variables],
        "warnings": list(parsed.warnings),
        "render_cases": rendered,
    }


CASES = sorted(FIXTURES.glob("*.md"))


@pytest.mark.parametrize("source", CASES, ids=[path.stem for path in CASES])
def test_prompt_fixture(source: Path) -> None:
    expected_path = source.with_suffix(".json")
    stored = json.loads(expected_path.read_text(encoding="utf-8"))
    actual = prompt_view(source, stored["render_cases"])
    if UPDATE:
        expected_path.write_text(
            json.dumps(actual, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        return
    assert actual == stored


def test_fixtures_exist() -> None:
    assert len(CASES) >= 4


# --- discovery ----------------------------------------------------------------------------


def test_discovery_follows_the_name_rule_and_keeps_first_appearance_order() -> None:
    text = "{{b}} {{ a }} {{b}} {{_x9}} {{9x}} {{a.b}} {{a b}} {{}} {{\ta\t}}"
    assert discover_variables(text) == ["b", "a", "_x9"]


def test_escaped_braces_are_never_variables() -> None:
    assert discover_variables(r"\{{name}} and {{real}}") == ["real"]
    result = render_prompt(r"\{{name}} {{real}}", (PromptVariable("real"),), {"real": "R"})
    assert result.rendered == "{{name}} R"


def test_placeholders_do_not_span_lines() -> None:
    assert discover_variables("{{\nname\n}}") == []


# --- prompt block ---------------------------------------------------------------------------


def test_whole_body_without_a_prompt_block() -> None:
    body = "Hello {{name}}\n```python\n{{x}}\n```\n"
    part = prompt_text(body)
    assert part.from_block is False
    assert part.text == body


def test_only_the_first_prompt_block_counts() -> None:
    body = "doc {{a}}\n```prompt\nfirst {{b}}\n```\n```prompt\nsecond {{c}}\n```\n"
    part = prompt_text(body)
    assert part.from_block is True
    assert part.text == "first {{b}}"
    assert discover_variables(part.text) == ["b"]


def test_a_backtick_info_string_with_backticks_is_not_a_fence() -> None:
    body = "``` prompt `x`\n{{a}}\n```\n"
    assert prompt_text(body).from_block is False


def test_crlf_bodies_keep_their_line_endings_inside_the_block() -> None:
    body = "```prompt\r\nline {{a}}\r\nnext\r\n```\r\n"
    part = prompt_text(body)
    assert part.from_block is True
    assert part.text == "line {{a}}\r\nnext\r"


# --- metadata -------------------------------------------------------------------------------


def test_metadata_must_be_a_list() -> None:
    found, warnings = variable_metadata({"name": "x"})
    assert found == {}
    assert warnings == ["`variables` must be a list of variable definitions."]


def test_select_without_options_falls_back_to_text() -> None:
    found, warnings = variable_metadata([{"name": "s", "type": "select"}])
    assert found["s"].type == "text"
    assert warnings


def test_options_are_bounded() -> None:
    found, _ = variable_metadata([{"name": "s", "type": "select", "options": list(range(500))}])
    assert len(found["s"].options) == 200


def test_metadata_for_names_not_in_the_text_is_a_warning() -> None:
    parsed = parse_prompt("{{a}}", {"variables": [{"name": "a"}, {"name": "b"}]})
    assert [variable.name for variable in parsed.variables] == ["a"]
    assert parsed.warnings == ("Variable `b` is defined but not used in the prompt.",)


# --- rendering ------------------------------------------------------------------------------


def test_values_then_defaults_then_missing() -> None:
    variables = (
        PromptVariable("a"),
        PromptVariable("b", default="B"),
        PromptVariable("c", required=True),
    )
    result = render_prompt("{{a}}|{{b}}|{{c}}", variables, {"a": "A", "b": ""})
    assert result.rendered == "A|B|{{c}}"
    assert result.missing == ("c",)
    assert result.invalid == ()


def test_values_are_inserted_literally() -> None:
    variables = (PromptVariable("a"), PromptVariable("b"))
    result = render_prompt("{{a}} {{b}}", variables, {"a": "{{b}}", "b": r"\1 $0 \{{"})
    assert result.rendered == r"{{b}} \1 $0 \{{"


def test_number_and_select_values_are_checked() -> None:
    variables = (
        PromptVariable("n", type="number"),
        PromptVariable("s", type="select", options=("x", "y")),
    )
    bad = render_prompt("{{n}} {{s}}", variables, {"n": "1,5", "s": "z"})
    assert [item.name for item in bad.invalid] == ["n", "s"]
    assert bad.rendered == "{{n}} {{s}}"
    good = render_prompt("{{n}} {{s}}", variables, {"n": "-1.5e3", "s": "y"})
    assert good.invalid == ()
    assert good.rendered == "-1.5e3 y"


def test_render_ignores_values_for_unknown_variables() -> None:
    result = render_prompt("{{a}}", (PromptVariable("a"),), {"a": "1", "zzz": "2"})
    assert result.rendered == "1"
