# markdown-spec

Shared Markdown fixtures that keep PromptOS's Markdown implementations in agreement:

- the Python indexer (`apps/api/app/markdown`),
- the PDF/HTML renderer (`apps/api/app/exporting`),
- the browser preview (`apps/web/src/lib`).

Each fixture is a `.md` input plus the expected JSON output: links, tags, headings, frontmatter and rendered HTML. Both the pytest and Vitest suites run against the same files.

The fixtures arrive in Phase 3, together with the Markdown parser. Any change to Markdown syntax adds fixtures here, and both test suites must pass. See [CLAUDE.md](../../CLAUDE.md).
