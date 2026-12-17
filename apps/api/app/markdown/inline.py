"""markdown-it-py inline rules for Obsidian syntax: wikilinks, embeds and tags.

Inline rules never run inside code spans or fenced blocks, so `[[link]]` and `#tag` in code
are ignored for free. Each token records `line_offset`: the number of line breaks before it
inside its inline block, used to report the source line.
"""

from __future__ import annotations

from markdown_it import MarkdownIt
from markdown_it.rules_inline import StateInline
from mdit_py_plugins.footnote import footnote_plugin

from app.markdown.tags import TAG_BODY, clean_tag


def _wikilink(state: StateInline, silent: bool) -> bool:
    source = state.src
    position = state.pos
    embed = source.startswith("![[", position)
    if not embed and not source.startswith("[[", position):
        return False
    start = position + (3 if embed else 2)
    end = source.find("]]", start)
    if end == -1:
        return False
    inner = source[start:end]
    if not inner.strip() or "\n" in inner or "[[" in inner:
        return False
    if not silent:
        token = state.push("wikilink", "", 0)
        token.content = inner
        token.meta = {"embed": embed, "line_offset": source.count("\n", 0, position)}
    state.pos = end + 2
    return True


def _tag(state: StateInline, silent: bool) -> bool:
    source = state.src
    position = state.pos
    if source[position] != "#":
        return False
    if position > 0 and not source[position - 1].isspace():
        return False
    match = TAG_BODY.match(source, position + 1)
    if not match:
        return False
    raw = match.group(0).rstrip("/")
    tag = clean_tag(raw)
    if tag is None:
        return False
    if not silent:
        token = state.push("tag", "", 0)
        token.content = tag
        token.meta = {"line_offset": source.count("\n", 0, position)}
    state.pos = position + 1 + len(raw)
    return True


def build_markdown() -> MarkdownIt:
    """The parser used for indexing. Raw HTML is recognized (and skipped) like in Obsidian."""
    md = MarkdownIt("commonmark", {"html": True}).enable(["table", "strikethrough"])
    md.use(footnote_plugin)
    md.inline.ruler.before("link", "wikilink", _wikilink)
    md.inline.ruler.before("link", "tag", _tag)
    return md
