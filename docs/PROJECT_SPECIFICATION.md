# PromptOS — Project Specification

> Status: Draft v1 · 2026-12-16 · Phase 0 output
> Related: [ARCHITECTURE.md](ARCHITECTURE.md) · [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) · [API_DESIGN.md](API_DESIGN.md) · [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md)

## 1. Vision

PromptOS is a self-hosted personal knowledge and AI workspace. It combines:

- an Obsidian-style Markdown vault,
- a structured prompt library,
- an AI assistant that works with the user's own notes,
- a visual automation builder,
- analytics,
- publication-quality PDF export.

It runs in the browser and installs as a PWA on desktop and Android.

## 2. Product principles

1. **Your files, forever.** Notes are plain `.md` files in an ordinary folder tree. The vault can be opened in Obsidian, VS Code or any text editor at any time. PromptOS keeps working when files are edited outside it.
2. **The database is an index, not the vault.** PostgreSQL stores accounts, indexes, revisions, sync state and application data. If the index is dropped, a rescan of the vault restores every note, link and tag.
3. **Private by default.** Nothing leaves the server unless the user chooses to send it. AI calls show exactly what context is shared. Local models (Ollama) are first-class.
4. **Real data only.** No placeholder statistics or fake examples in product views. Empty states explain how to get started.
5. **Calm, premium interface.** Apple-inspired restraint: typography first, generous spacing, subtle depth, and motion that explains rather than decorates.
6. **Keyboard-first on desktop, touch-first on mobile.**
7. **Safe automation.** Workflows and agents can only use vetted, declared capabilities. User-supplied code is never executed.

## 3. Users and deployment model

**Primary user:** one technical person, such as a developer, student or researcher. They run PromptOS on a laptop, home server or VPS and use it from a desktop and an Android phone.

**Key scenarios**
- Write and organize technical notes, then navigate them with wikilinks, backlinks, tags and the graph.
- Keep a library of reusable prompts with variables: fill them in, run them against a chosen model, and see which prompts get used.
- Ask the assistant questions grounded in selected notes, and save good answers as notes.
- Automate chores, such as auto-tagging new notes or generating a daily learning summary.
- Export a note, folder or collection as a polished PDF, or the whole vault as a ZIP.
- Capture an idea on the phone while offline, find it on the PC later, and resolve the rare conflicting edit explicitly.

**Deployment model (decision):** one deployment serves one vault. The first account, created in the setup wizard, owns it. The owner can add more accounts with the `editor` or `viewer` role. Self-registration is disabled by default. The data model is ready for multiple vaults (`vault_id` on every vault-scoped table), but multiple vaults per deployment are out of scope for v1.

**Network requirement:** service workers and PWA installation need a secure context. Android devices must therefore reach PromptOS over **HTTPS** (a domain with automatic TLS, or Tailscale HTTPS), not `http://192.168.x.x`. See [ARCHITECTURE.md §3](ARCHITECTURE.md#3-deployment-topology).

## 4. Scope

**In scope for v1:** the capabilities in Prompts 1–12. That covers the vault, editor, prompts, knowledge features, graph, export and portability, dashboard and analytics, AI assistant, automation, PWA with offline sync, and hardening.

**Out of scope for v1:**
- real-time collaborative editing (CRDT),
- multiple vaults per deployment,
- native mobile apps,
- iOS-specific features (iOS Safari is best-effort),
- a plugin marketplace,
- end-to-end encryption,
- public web publishing,
- code-execution nodes in workflows,
- an Obsidian-style inline "live preview" editor (stretch goal; v1 ships edit, preview and split modes).

## 5. Functional requirements

### 5.1 Vault and files
- CRUD for notes and folders. Rename and move preserve note identity, and rename can update incoming links (a setting, on by default).
- Delete moves items to `.trash/`. They can be restored for 30 days (configurable), and full revision history is kept.
- Attachments: upload, validate, embed, list and delete.
- Duplicate-path detection is case-insensitive and uses Unicode NFC normalization.
- External edits (Obsidian, git, a text editor) are detected and indexed automatically.
- Revision history lists versions, compares two versions and restores a version.
- Index maintenance: a reconciliation scan at startup, a file watcher, and a manual "Rebuild index" action.

### 5.2 Editor (CodeMirror 6)
- Edit, preview and split modes. Markdown syntax highlighting, plus language highlighting inside code blocks.
- Formatting shortcuts for headings, bold and italic, lists, checklists, tables, code blocks, blockquotes, links and images.
- Autosave: after 1 s of inactivity, at most every 5 s while typing, and on blur or navigation. Ctrl/Cmd+S saves immediately.
- Undo and redo with per-document history.
- Status bar with word count, reading time (220 wpm), save state and sync state.
- Images can be dropped or pasted. They upload as attachments and the editor inserts `![[file]]`.
- Wikilink (`[[`) and tag (`#`) autocomplete. Ctrl/Cmd+click follows a link.
- Breadcrumbs, a document title field, and a properties panel for frontmatter.

### 5.3 Prompts
- A prompt is a Markdown note with `type: prompt` (format in §6.7).
- A variables form is generated from `{{variables}}` and optional variable metadata.
- Actions: copy (rendered or raw), execute (streams into the assistant), duplicate, edit, favorite, export (MD or PDF), view versions, compare versions, restore.
- Usage statistics (copies, executions, last used, models used) are recorded in the database, not in the file.

### 5.4 Knowledge management
- Wikilinks, embeds, aliases, backlinks, unlinked mentions (stretch), and a broken-link report.
- Clicking an unresolved link offers to create the note, and lists close matches.
- Inline and frontmatter tags, nested tags, tag tree with counts, tag filtering and tag suggestions.
- Templates, with Obsidian-compatible placeholders (§6.10).
- Search:
  - full-text search over title, content, tags and aliases,
  - filters for folder, type, tag, favorite and date ranges,
  - query operators: `tag:#x`, `path:Folder`, `type:prompt`, `"exact phrase"`, `-exclude`,
  - highlighted snippets in the results.
- Favorites, recent files (opened and edited), and quick capture from anywhere, including the Android share sheet.
- Command palette and quick switcher (shortcuts in §5.11).

### 5.5 Knowledge graph
- A global graph and a local graph (depth 1–3 around a note).
- Node styles per type: note, prompt, project, collection, unresolved. Isolated (orphan) notes are flagged.
- Zoom, pan and drag. Hovering a node shows a summary card, and clicking opens the note.
- Search within the graph, filters (tag, folder, type, orphans, unresolved), and neighbor highlighting.
- Settings for forces, label density and node size by degree.
- Stays smooth with 5,000 nodes and 20,000 edges on a mid-range laptop (WebGL rendering).

### 5.6 Export and portability
- PDF export of a note, a prompt, a selection of notes, a collection or a folder (one PDF per export).
- PDF options:
  - A4, Letter or A5 page size, with configurable margins,
  - title, subtitle, description, author and date,
  - table of contents with page numbers,
  - page numbers, header and footer,
  - metadata block,
  - light or dark theme,
  - a preview before export.
- PDF rendering covers syntax-highlighted code, tables with repeating headers, images, clickable links, blockquotes and callouts, checklists, and sensible page breaks.
- Downloads: a single `.md` file, a folder as ZIP, or the whole vault as ZIP. Folder structure, attachments and frontmatter are preserved. The output is Obsidian-compatible.
- Import of a Markdown vault from a ZIP: validate, show a report, choose a conflict strategy, then commit.

### 5.7 Dashboard and analytics
- **Dashboard widgets:**
  - totals for notes, prompts and collections,
  - favorite prompts,
  - recently opened and recently created notes,
  - activity feed,
  - storage usage,
  - active automations,
  - AI activity.
- **Analytics:**
  - notes created over time,
  - top prompts, top tags and most active collections,
  - prompt executions,
  - AI usage by model and provider,
  - token usage, and estimated cost when pricing is known,
  - automation runs and failures.
- Interactions: time-range presets, custom dates, collection filter, chart tooltips, and drill-down to the underlying list.
- Customization: add, remove, rearrange and resize widgets. Layouts are saved per user.
- Every number comes from real records. A new vault shows guided empty states.

### 5.8 AI assistant
- **Providers:** Ollama, OpenAI-compatible APIs (OpenAI, LM Studio, OpenRouter, vLLM, etc.), Anthropic and Google Gemini. Several can be configured, and the provider and model can be chosen per conversation.
- **Modes:**
  - *Chat:* Q&A, summaries, explanations and questions over the vault.
  - *Prompt Engineer:* generate, improve, analyze (structured quality report), detect missing instructions, adapt to another model, generate templates, compare versions.
  - *Agent:* uses approved tools such as search, read, create note, tag, organize, create prompt template and propose workflow.
- **Context scope:** none, specific notes, collections, folders, or the entire vault. The assistant shows exactly which excerpts will be sent.
- **Chat interface:**
  - streaming responses with Markdown and code highlighting,
  - conversation history,
  - copy, regenerate, and save as note,
  - attaching notes as context.
- **Safety:**
  - API keys stay on the server,
  - external providers never receive vault context without the user selecting it,
  - sending vault-wide context to an external provider needs explicit confirmation,
  - folders or notes can be excluded from AI (`ai: exclude` in frontmatter, or a settings list),
  - write and destructive tool calls need approval,
  - every tool execution is logged.

### 5.9 Automation Studio
- A visual editor (React Flow) with a node palette, drag-and-drop, connections, a per-node config panel and live validation.
- **Triggers:** manual, schedule (cron with presets), note created, note updated (settled, not per keystroke), prompt created, webhook.
- **AI nodes:** generate text, improve prompt, summarize note, classify note, generate tags, analyze content.
- **Vault actions:** create note, update note, move note, add tags, create collection, save AI result.
- **Utility nodes:** condition, text transform, delay, filter, notification (in-app; outbound webhook only to allowlisted domains).
- **Lifecycle:** save, duplicate, activate or deactivate, run manually, execution history, per-node logs and errors, retry from the failed node.
- **Safety:** no code nodes, an HTTP allowlist with SSRF protection, schema-validated node input and output, redacted secrets, and confirmation for destructive actions.

### 5.10 PWA, offline and sync
- Installable on Linux, Windows, macOS and Android (manifest, icons, service worker, offline app shell).
- IndexedDB caches note metadata, the content of opened, recent, favorite and pinned notes, and user preferences.
- Offline: read cached notes, edit cached notes, create notes, and update metadata.
- Sync:
  - an outbox queue, with revision checks on every write,
  - a change feed,
  - conflict detection that preserves both versions, plus a resolution UI (keep mine, keep theirs, merge, keep both),
  - status indicators, and retry when the connection returns.
- Mobile:
  - bottom navigation and a touch-friendly editor toolbar,
  - quick capture, favorites and global search,
  - Android share target,
  - file import and export,
  - correct virtual-keyboard behavior.

### 5.11 Keyboard shortcuts

Every shortcut can be rebound in Settings. Browsers reserve some combinations in normal tabs, so those have fallbacks. They work fully in the installed PWA window where the browser allows it.

| Action | Default | Fallback |
|---|---|---|
| Command palette | Ctrl/Cmd+K | — |
| Quick switcher | Ctrl/Cmd+P (replaces Print inside the app) | Ctrl/Cmd+O |
| New note | Ctrl/Cmd+N (reserved by browsers in tabs) | Alt+N |
| Save now | Ctrl/Cmd+S | — |
| Command actions | Ctrl/Cmd+Shift+P (reserved by Firefox) | F1 |
| Quick capture | Alt+Shift+N | — |
| Toggle edit/preview | Ctrl/Cmd+E | — |
| Toggle left/right panel | Ctrl/Cmd+\ and Ctrl/Cmd+Shift+\ | — |

Ctrl+Alt combinations are avoided because they produce characters (AltGr) on AZERTY and other European keyboard layouts.

### 5.12 Accounts and settings
- A first-run setup wizard creates the owner account, initializes the vault, and optionally creates starter folders and templates.
- Login and logout, change password, and a list of active sessions and devices with revoke.
- Personal access tokens for scripts.
- Settings: appearance, editor, vault (attachment folder, trash retention, link updates on rename), AI providers and privacy, automation policies, shortcuts, and backups (admin).

## 6. Vault and Markdown format (file contract)

The vault format is a public contract. Anything PromptOS writes must read naturally in Obsidian.

### 6.1 Layout

```text
vault-data/
├── General/
├── Programming/
│   ├── Python/
│   ├── C++/
│   └── Rust/
├── AI/
├── Cybersecurity/
├── DevOps/
├── Prompts/
├── Projects/
├── Collections/      # collection documents (type: collection)
├── Templates/        # note templates
├── Attachments/      # default location for uploaded files
├── .trash/           # deleted items, same convention as Obsidian's ".trash"
├── .promptos/        # reserved for portable PromptOS data (e.g. export manifests); ignored by Obsidian
└── .obsidian/        # left untouched if present
```

The starter folders are created at setup only if the vault is empty. They are conventions, not requirements: any folder tree works. A note's **type comes from frontmatter, never from its folder.**

### 6.2 File and path rules
- Notes are `.md` files encoded in UTF-8. A BOM is tolerated and preserved. The existing line-ending style is preserved, and new files use LF.
- Paths are vault-relative, use `/` and are normalized to Unicode NFC.
- These characters are forbidden in names, for portability with Windows and Obsidian links: `\ / : * ? " < > |` and `# ^ [ ] |`.
- Also forbidden: names with a leading `.`, a trailing space or dot, Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1–9`, `LPT1–9`), segments over 255 bytes, and relative paths over 240 characters.
- **Uniqueness is case-insensitive.** `Note.md` and `note.md` cannot coexist, so the vault survives being copied to macOS or Windows.
- Hidden folders (`.trash`, `.promptos`, `.obsidian`, `.git`) are never indexed as notes.

### 6.3 Frontmatter

```yaml
---
id: 0194c8e2-7d1a-7b3e-9f20-5a1c3e9d4b10
title: Example Note
created: 2026-12-16T10:00:00Z
updated: 2026-12-16T10:00:00Z
tags:
  - programming
  - learning
aliases: []
type: note
favorite: false
---
```

| Key | Type | Written by PromptOS | Meaning |
|---|---|---|---|
| `id` | UUIDv7 string | on create | Stable identity across renames and moves. Never reused. |
| `title` | string | on create | Display title. Defaults to the filename when missing. |
| `created` | ISO 8601 UTC | on create | Creation time. |
| `updated` | ISO 8601 UTC | on every PromptOS save | Last modification through PromptOS. |
| `tags` | list[str] | user | Tags without `#`. Nested tags use `/`. |
| `aliases` | list[str] | user | Alternative names for linking and search. |
| `type` | `note` \| `prompt` \| `project` \| `collection` \| `template` | user | Document kind. Default `note`. |
| `favorite` | bool | user | Bookmark. |
| *(any other key)* | any | — | Always preserved verbatim. |

**Rules**
- Frontmatter is edited with a **round-trip YAML parser** that preserves key order, comments, quoting and unknown keys. PromptOS never reformats a user's YAML.
- When the YAML is invalid, the note is indexed (body only), flagged in the UI, and never rewritten automatically.
- A note without an `id` (for example, one imported from Obsidian) gets one in the index. The id is written to the file the next time PromptOS saves that note (setting `write_ids_to_frontmatter`, on by default).
- When two files share an `id` (a file copied in a file manager), the earlier path keeps the id and the copy gets a new one.
- The filename is the canonical link target, as in Obsidian. Renaming a note in PromptOS renames the file and updates `title` together.

### 6.4 Document types

| Type | Purpose | Graph style |
|---|---|---|
| `note` | General knowledge | Neutral circle |
| `prompt` | Reusable AI prompt (§6.7) | Blue |
| `project` | Project hub, with optional `status: active \| paused \| done` | Green, larger |
| `collection` | Curated list of documents (§6.8) | Violet ring |
| `template` | Template body (§6.10) | Hidden from the graph by default |
| *(unresolved)* | Link target that does not exist yet | Hollow, dashed |

### 6.5 Links
- Supported forms:
  - `[[Note]]`, `[[Note|Display text]]`, `[[Folder/Note]]`,
  - `[[Note#Heading]]`, `[[Note#^block-id]]`,
  - `![[Note]]` (embed),
  - `![[image.png]]` and `![[image.png|300]]`,
  - Markdown links `[text](relative/path.md)` and `[text](https://…)`.
- Links inside code spans and code blocks are ignored.
- Resolution follows Obsidian's rules: exact path first, then a unique filename, then the closest folder, then the shortest path. See [ARCHITECTURE.md §8.4](ARCHITECTURE.md#84-link-resolution).
- New links are written in the shortest unambiguous form, like Obsidian's default.
- **Aliases:** in PromptOS, `[[Alias]]` resolves to the aliased note. Autocomplete inserts `[[Filename|Alias]]` so the link also works in Obsidian.

### 6.6 Tags
- Sources: inline `#tag` and `#nested/tag`, plus the frontmatter `tags:` list.
- Allowed characters: Unicode letters, digits, `_`, `-` and `/`. A tag needs at least one non-digit.
- Matching is case-insensitive, and the display keeps the first-seen casing.
- These are not tags: `#` inside code, heading markers, URL fragments, and `#123`.

### 6.7 Prompts

````markdown
---
id: 0194c8e2-8a00-7c11-8d42-1b2c3d4e5f60
title: Technical Report Generator
type: prompt
description: Generates a structured technical report for a given audience.
category: Writing
tags: [prompt, writing]
model: claude-sonnet-5-5        # preference only, never a requirement
variables:                      # optional metadata; variables are discovered from the content
  - name: audience
    default: software engineers
  - name: pages
    type: number
    default: 5
favorite: false
created: 2026-12-16T10:00:00Z
updated: 2026-12-16T10:00:00Z
---

Write a professional technical report about {{project_name}}.

Target audience: {{audience}}.

Number of pages: {{pages}}.
````

- Variable syntax is `{{name}}`, with names matching `[A-Za-z_][A-Za-z0-9_]*`. A literal `{{` is written `\{{`.
- Variable metadata fields: `description`, `default`, `type` (`text` \| `multiline` \| `number` \| `select`), `options`, `required`.
- The **prompt content is the whole body**, unless the body contains a fenced block with info string `prompt`. In that case only that block is the prompt, and the rest of the body is documentation.
- Version history uses note revisions. "Save version" creates a named revision that is kept permanently.

### 6.8 Collections

```markdown
---
id: 0194c8e2-9b00-7d22-9e53-2c3d4e5f6a70
title: Rust Learning Path
type: collection
description: Everything for learning Rust systems programming.
items:
  - "[[Ownership and Borrowing]]"
  - "[[Rust Error Handling]]"
  - "[[Prompts/Explain Rust Code]]"
query: "tag:#rust type:note"    # optional: dynamic members, appended after items, never written to the file
---

Free-form notes about this collection.
```

Collections are Markdown documents, so they stay portable: Obsidian shows `items` as clickable links in Properties. Member order is the order of `items`.

### 6.9 Projects
A project uses `type: project`, an optional `status`, and links or `items` like a collection. Projects act as hubs in the graph and on the dashboard.

### 6.10 Templates
- Templates live in `Templates/` (configurable) and use the placeholders of Obsidian's core Templates plugin: `{{title}}`, `{{date}}`, `{{time}}`, `{{date:YYYY-MM-DD}}`.
- Any other `{{…}}` is left untouched, so prompt templates keep their variables.
- Starter templates: Technical documentation, Meeting notes, Programming note, Project documentation, Prompt template, Learning note.

### 6.11 Attachments and trash
- Attachments are saved in `Attachments/` (configurable) and embedded as `![[file.ext]]`.
- Default allowed types: png, jpg, gif, webp, svg (always served as a download), pdf, txt, csv, json, mp3, m4a, wav. Default maximum: 25 MB.
- Deleted items move to `.trash/<original relative path>`, with a numeric suffix on collision. They are purged after the retention period. Revisions in the database still allow recovery of note content after a purge.

## 7. Design direction

- **Identity:** original, Apple-inspired, calm. No copied product chrome. Gradients and glass are reserved for a few floating surfaces.
- **Typography:**
  - UI font stack: `"Inter Variable", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI Variable", Roboto, sans-serif`.
  - Monospace: `"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace`.
  - Inter and JetBrains Mono (OFL licence) are bundled locally (`@fontsource-variable/*`), with no CDN. The PDF export (Phase 7) uses them too.
  - SF Pro is not bundled: its licence forbids use outside Apple platforms.
  - *Changed in Phase 2:* the stack used to start with the system fonts. Prompt 2 makes Inter the primary UI font, so text renders the same on every platform and in screenshots. System fonts remain as fallbacks.
  - Type scale (tokens): Display 40, H1 28, H2 22, H3 18, H4 15, Body large 16, Body 14, Body small 13, Caption 12, Label 13 (medium), Code 13 px.
- **Color:** a neutral grey canvas with near-white and near-black surfaces, a premium blue primary, a violet accent used only for AI features, and semantic success, warning and error colors. Light and dark themes are both designed (not inverted). Contrast meets WCAG 2.2 AA.
- **Shape and depth:** radii of 6, 10, 14 and 20 px; a 4 px spacing scale; three subtle shadow levels; hairline borders.
- **Translucency:** backdrop blur only on floating toolbars, the command palette, popovers, the mobile tab bar and modal scrims, with an opaque fallback.
- **Motion:** 120–240 ms ease-out with spring-like entrances. Layout animations are kept to a minimum. `prefers-reduced-motion` is honored.
- **Responsive breakpoints:**

  | Width | Layout |
  |---|---|
  | Below 640 px | Mobile: bottom tab bar, single pane, sheets |
  | 640–1023 px | Tablet: collapsible rail plus content |
  | 1024 px and up | Desktop: sidebar, three-pane vault |
  | 1440 px and up | Wide: comfortable reading width |

- **Navigation:** eight sections: Dashboard, Vault, Prompts, Knowledge Graph, Analytics, AI Assistant, Automation Studio and Settings, plus System status under Settings. The mobile tab bar holds Dashboard, Vault, Prompts, Assistant and More.
  - *Changed in Phase 2 (Prompt 2):* Prompts became its own section instead of "Prompt Vault". Collections live in the Vault explorer (Phase 4) rather than in the main navigation.
  - The tab bar shows Prompts in the slot planned for Capture until quick capture ships (Phase 5); Capture then takes that slot back.
- **Icons:** Lucide only, 1.5 px stroke.

## 8. Non-functional requirements

| Area | Target |
|---|---|
| Scale | 10,000 notes, 2 GB of attachments, 50,000 links per vault |
| Note open | Under 100 ms from the local cache, under 300 ms from the server (p95) |
| Search | Under 200 ms p95 on 10,000 notes |
| Save | Under 150 ms p95 for a 50 KB note, server-side |
| Graph | At least 30 fps with 5,000 nodes on a mid-range laptop |
| Initial load | Under 2.5 s LCP on 4G mid-range Android. Heavy modules (graph, workflows, charts, PDF preview) load lazily. |
| Reliability | No data loss: atomic writes, revisions, trash, daily backups, and an index that can always be rebuilt |
| Security | OWASP ASVS L2-inspired: sessions, CSRF, CSP, rate limits, upload validation, path safety, secret encryption |
| Accessibility | WCAG 2.2 AA, full keyboard operation, visible focus, screen-reader labels |
| Browsers | Last 2 versions of Chrome, Edge, Firefox and Safari on desktop; Chrome on Android. iOS Safari is best-effort. |
| Portability | Obsidian opens the vault without migration. ZIP exports are vault-compatible. |
| Internationalization | English UI first. All strings are externalized so other languages can be added. |

## 9. Glossary

| Term | Meaning |
|---|---|
| Vault | The folder tree of Markdown files and attachments |
| Index | Derived PostgreSQL tables (notes, links, tags, chunks) that can be rebuilt from the vault |
| Revision | Content hash (sha256) identifying an exact version of a note file |
| Version | Per-note counter that increments with every accepted change |
| Change feed | Ordered log of vault changes (`change_log`) used by sync and triggers |
| Outbox | Client-side queue of pending writes made while offline |
| Origin | Who caused a change: `web`, `sync`, `external`, `workflow`, `agent`, `import`, `restore` |
| Context scope | The notes the assistant may use for a request |

## 10. Open questions

These are assumed for now and can be changed.

1. **Hosting target** (laptop, home server or VPS) and how Android reaches it: assumed Tailscale HTTPS or a domain.
2. **UI language:** assumed English first, with strings externalized for French later.
3. **AI providers:** assumed Ollama locally plus at least one external API key.
4. **Multiple accounts:** assumed a single owner, with optional editor and viewer accounts.
