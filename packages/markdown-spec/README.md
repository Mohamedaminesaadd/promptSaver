# markdown-spec

Shared Markdown fixtures that keep PromptOS's Markdown implementations in agreement:

- the Python indexer (`apps/api/app/markdown`), since Phase 3;
- the browser preview (`apps/web/src/lib`), from Phase 4;
- the PDF/HTML renderer (`apps/api/app/exporting`), from the export phase.

Any change to Markdown syntax adds or updates fixtures here, and every suite that reads them must pass. See [CLAUDE.md](../../CLAUDE.md).

## Format

Each fixture is a pair in `fixtures/`:

- `<name>.md`: the input, exactly as it would sit in a vault. Line endings and a byte-order mark are part of the input (`crlf.md` uses CRLF).
- `<name>.json`: the expected **index view** of that file. It contains:
  - the encoding (`bom`, `newline`);
  - the frontmatter: `has_frontmatter`, `frontmatter_valid`, the parsed `frontmatter`, and the derived `file_id`, `title`, `type`, `favorite`, `created`, `updated`, `aliases` and `tags`;
  - the body structure: `headings` (level, text, anchor, line), `block_ids`, `links` and `tasks`;
  - the derived `word_count` and `excerpt`.

Each tag records its `name`, its `display` form and its `source` (`frontmatter` or `inline`).

Each link records its `kind` (wikilink, embed, markdown or property), `target`, `fragment`, `display` and `line`, plus `to_note` and `exact_path`.

Conventions:

- Lines are 1-based and count from the top of the file, frontmatter included.
- Links found in frontmatter properties report line 1.
- Without a `title` property, the title is the file name without its extension.
- `type` is one of `note`, `prompt`, `project`, `collection` and `template`; any other value falls back to `note`.
- Every fixture is parsed as if it were stored in the folder `Notes/Sub`, which is what relative Markdown links resolve against.

Rendered HTML is not part of the fixtures yet. HTML expectations arrive with the preview (Phase 4), and the Vitest side reads the same files then.

## Running and updating

```bash
cd apps/api
.venv/bin/pytest tests/unit/test_markdown_spec.py
```

After a deliberate syntax change, regenerate the JSON and review the diff before committing it. The JSON is the contract the other implementations are tested against.

```bash
UPDATE_MARKDOWN_FIXTURES=1 .venv/bin/pytest tests/unit/test_markdown_spec.py
```
