/**
 * An in-memory model of the vault API for tests, independent of any mocking library:
 * Vitest serves it through MSW (`fake-vault.ts`), Playwright through `context.route`
 * (`tests/e2e/support/vault-backend.ts`). It keeps the contract the frontend depends on:
 * revisions change on every write, a stale `base_revision` gets the 409
 * `revision_conflict` problem with the current note, metadata changes are merge patches,
 * and prompt usage lives outside the note.
 *
 * Values here are test inputs, not product data. Relative imports only: the e2e project
 * compiles this file without the `@/` alias.
 */
import { diffLines } from "../lib/diff";
import type {
  AttachmentInfo,
  Note,
  NoteSummary,
  PromptDetail,
  PromptStats,
  RevisionInfo,
  TreeNode,
  UserPreferences,
  UserPreferencesPatch,
} from "../types/api";

export interface ModelRequest {
  method: string;
  /** Path after `/api/v1`, e.g. `/notes/<id>`. */
  path: string;
  query: URLSearchParams;
  /** Parsed JSON body, or null. */
  body: unknown;
  /** The `file` part of a multipart upload. */
  file?: { name: string; type: string; size: number };
}

export interface ModelResponse {
  status: number;
  /** JSON body; null for 204. */
  body: unknown;
  contentType: string;
}

interface StoredNote {
  note: Note;
  history: {
    version: number;
    content: string;
    revision: string;
    name: string | null;
    at: string;
  }[];
}

export interface SeedNote {
  id?: string;
  path: string;
  content?: string;
  type?: Note["type"];
  favorite?: boolean;
  tags?: string[];
}

export interface VaultModelOptions {
  /** `GET /auth/me` answer. */
  me: { user: { id: string } };
  /** `GET /vault` answer. */
  vaultInfo: unknown;
  preferences?: UserPreferencesPatch;
  /** Folders that exist without notes (as after a fresh setup). */
  folders?: readonly string[];
  /** Timestamp of every write (fixed, so screens render the same way on every run). */
  now?: string;
}

let counter = 0;
/** A UUID-shaped id; the prefix (one hex digit) tells kinds apart when debugging. */
const nextId = (prefix: string) => {
  counter += 1;
  return `0193e0a0-0000-7000-8000-${prefix}${counter.toString(16).padStart(11, "0")}`;
};

function frontmatterOf(content: string): { data: Record<string, unknown>; error: string | null } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!match) return { data: {}, error: null };
  const data: Record<string, unknown> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const pair = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!pair?.[1]) {
      if (line.trim() && !line.startsWith(" ") && !line.startsWith("-")) {
        return { data: {}, error: `could not parse line: ${line}` };
      }
      continue;
    }
    const raw = (pair[2] ?? "").trim();
    if (raw.startsWith("[") && raw.endsWith("]")) {
      data[pair[1]] = raw
        .slice(1, -1)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (raw === "true" || raw === "false") {
      data[pair[1]] = raw === "true";
    } else {
      data[pair[1]] = raw;
    }
  }
  return { data, error: null };
}

/** A frontmatter value in the flow style the parser above reads back. */
function yamlValue(value: unknown): string {
  if (typeof value === "string") return /^[\w .,/-]*$/.test(value) ? value : JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return `[${value.join(", ")}]`;
  }
  return JSON.stringify(value);
}

/** Set frontmatter keys (null removes one), keeping the other lines as written. */
function withFrontmatter(content: string, values: Record<string, unknown>): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  const lines = match ? (match[1] ?? "").split(/\r?\n/) : [];
  const body = match ? content.slice(match[0].length) : content;
  for (const [key, value] of Object.entries(values)) {
    const index = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (value === null) {
      if (index >= 0) lines.splice(index, 1);
    } else if (index >= 0) {
      lines[index] = `${key}: ${yamlValue(value)}`;
    } else {
      lines.push(`${key}: ${yamlValue(value)}`);
    }
  }
  return lines.length > 0 ? `---\n${lines.join("\n")}\n---\n${body}` : body;
}

export function summaryOf(note: Note): NoteSummary {
  return {
    id: note.id,
    path: note.path,
    title: note.title,
    type: note.type,
    tags: note.tags,
    aliases: note.aliases,
    favorite: note.favorite,
    revision: note.revision,
    version: note.version,
    word_count: note.word_count,
    excerpt: note.excerpt,
    created_at: note.created_at,
    updated_at: note.updated_at,
  };
}

/** The server fills in defaults, as the real settings endpoint does. */
function applyPreferences(base: UserPreferences, patch: UserPreferencesPatch): UserPreferences {
  const editor = { ...base.editor, ...patch.editor };
  const preview = { ...base.preview, ...patch.preview };
  return {
    theme: patch.theme ?? base.theme,
    editor: {
      line_numbers: editor.line_numbers ?? false,
      default_mode: editor.default_mode ?? "edit",
      wrap_lines: editor.wrap_lines ?? true,
    },
    preview: { external_images: preview.external_images ?? false },
  };
}

type Handler = (request: ModelRequest, params: Record<string, string>) => ModelResponse;

export function createVaultModel(seed: readonly SeedNote[], options: VaultModelOptions) {
  const now = options.now ?? "2026-12-16T10:00:00Z";
  const notes = new Map<string, StoredNote>();
  const attachments: AttachmentInfo[] = [];
  /** Folders created empty (folders that hold notes come from the note paths). */
  const folders = new Set<string>(options.folders);
  const usage = new Map<string, PromptStats>();
  const recent: string[] = [];
  let preferences = applyPreferences({ theme: "system" }, options.preferences ?? {});
  let revisionSeq = 0;

  const json = (body: unknown, status = 200): ModelResponse => ({
    status,
    body,
    contentType: "application/json",
  });
  const problem = (status: number, code: string, detail: string, extra: object = {}) => ({
    status,
    body: {
      type: `urn:promptos:problem:${code}`,
      title: detail,
      status,
      code,
      detail,
      request_id: "test",
      ...extra,
    },
    contentType: "application/problem+json",
  });
  const notFound = () => problem(404, "not_found", "Not found.");
  const conflict = (current: Note, base: string) =>
    problem(409, "revision_conflict", "The note changed since base_revision.", {
      conflict_id: nextId("c"),
      base_revision: base,
      current,
      merge_suggestion: null,
    });

  const build = (id: string, path: string, content: string, previous?: Note): Note => {
    revisionSeq += 1;
    const { data, error } = frontmatterOf(content);
    const name = path.split("/").at(-1)?.replace(/\.md$/i, "") ?? path;
    const tags = Array.isArray(data.tags) ? (data.tags as string[]) : [];
    const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    return {
      id,
      path,
      title: typeof data.title === "string" && data.title ? data.title : name,
      type: (typeof data.type === "string" ? data.type : "note") as Note["type"],
      tags,
      aliases: Array.isArray(data.aliases) ? (data.aliases as string[]) : [],
      favorite: data.favorite === true,
      revision: `rev-${String(revisionSeq)}`,
      version: (previous?.version ?? 0) + 1,
      word_count: body.split(/\s+/).filter(Boolean).length,
      excerpt: body.trim().slice(0, 80) || null,
      created_at: previous?.created_at ?? now,
      updated_at: now,
      content,
      frontmatter: error ? {} : data,
      frontmatter_error: error,
      body_offset: content.length - body.length,
      outgoing_links: [],
      headings: [],
    };
  };

  const store = (note: Note, name: string | null = null) => {
    const entry = notes.get(note.id) ?? { note, history: [] };
    entry.note = note;
    entry.history.push({
      version: note.version,
      content: note.content,
      revision: note.revision,
      name,
      at: now,
    });
    notes.set(note.id, entry);
    return note;
  };

  for (const item of seed) {
    const frontmatter = [
      item.type ? `type: ${item.type}` : null,
      item.favorite ? "favorite: true" : null,
      item.tags ? `tags: [${item.tags.join(", ")}]` : null,
    ].filter(Boolean);
    const content =
      item.content ??
      (frontmatter.length > 0 ? `---\n${frontmatter.join("\n")}\n---\n` : "") + "Body text.\n";
    store(build(item.id ?? nextId("a"), item.path, content));
  }

  const get = (id: string) => notes.get(id)?.note;
  const allNotes = () => [...notes.values()].map((entry) => entry.note);
  const pathTaken = (path: string) =>
    allNotes().some((note) => note.path.toLowerCase() === path.toLowerCase());

  /** Another tab or Obsidian writes the file (the server's revision moves on). */
  const externalEdit = (id: string, content: string) => {
    const current = get(id);
    if (!current) throw new Error(`no note ${id}`);
    return store(build(id, current.path, content, current));
  };

  const tree = (): TreeNode => {
    const root: TreeNode = { path: "", name: "", folders: [], notes: [], truncated: false };
    const folderFor = (path: string): TreeNode => {
      if (!path) return root;
      const parts = path.split("/");
      let node = root;
      parts.forEach((part, index) => {
        const folderPath = parts.slice(0, index + 1).join("/");
        let child = node.folders.find((folder) => folder.path === folderPath);
        if (!child) {
          child = { path: folderPath, name: part, folders: [], notes: [], truncated: false };
          node.folders.push(child);
        }
        node = child;
      });
      return node;
    };
    for (const folder of folders) folderFor(folder);
    for (const note of allNotes()) {
      folderFor(note.path.split("/").slice(0, -1).join("/")).notes.push(summaryOf(note));
    }
    return root;
  };

  const revisionInfo = (entry: StoredNote, item: StoredNote["history"][number]): RevisionInfo => {
    const index = entry.history.indexOf(item);
    return {
      version: item.version,
      revision: item.revision,
      parent_revision: index > 0 ? (entry.history[index - 1]?.revision ?? null) : null,
      path: entry.note.path,
      origin: "web",
      origin_ref: null,
      author_id: options.me.user.id,
      device_id: null,
      name: item.name,
      size: item.content.length,
      created_at: item.at,
    };
  };

  const statsFor = (id: string): PromptStats =>
    usage.get(id) ?? { uses: 0, copies: 0, exports: 0, executions: 0, last_used_at: null };

  const promptDetail = (note: Note): PromptDetail => {
    const body = note.content.slice(note.body_offset);
    const block = /```prompt\n([\s\S]*?)\n```/.exec(body);
    const text = block?.[1] ?? body;
    const names = [
      ...new Set([...text.matchAll(/(?<!\\)\{\{\s*([A-Za-z_]\w*)\s*\}\}/g)].map((m) => m[1] ?? "")),
    ];
    const string = (key: string) =>
      typeof note.frontmatter[key] === "string" ? note.frontmatter[key] : null;
    return {
      note,
      description: string("description"),
      category: string("category"),
      model: string("model"),
      prompt_text: text,
      from_block: block !== null,
      variables: names.map((name) => ({
        name,
        type: "text" as const,
        default: null,
        description: null,
        required: name === "topic",
        options: [],
      })),
      warnings: [],
      stats: statsFor(note.id),
    };
  };

  const trashItem = (entityType: string, entityId: string | null, path: string) =>
    json({
      id: nextId("e"),
      entity_type: entityType,
      entity_id: entityId,
      original_path: path,
      deleted_at: now,
      deleted_by: null,
      purge_after: now,
    });

  /** JSON body fields, read without trusting their shape. */
  const field = (request: ModelRequest, key: string): unknown =>
    typeof request.body === "object" && request.body !== null
      ? (request.body as Record<string, unknown>)[key]
      : undefined;
  const text = (request: ModelRequest, key: string): string | undefined => {
    const value = field(request, key);
    return typeof value === "string" ? value : undefined;
  };

  const routes: [method: string, pattern: string, handler: Handler][] = [
    ["GET", "/auth/me", () => json(options.me)],
    ["GET", "/vault", () => json(options.vaultInfo)],
    ["GET", "/vault/tree", () => json(tree())],
    ["GET", "/settings", () => json(preferences)],
    [
      "PATCH",
      "/settings",
      (request) => {
        preferences = applyPreferences(preferences, request.body ?? {});
        return json(preferences);
      },
    ],
    [
      "GET",
      "/recent",
      (request) => {
        const kind = request.query.get("kind") ?? "opened";
        const items =
          kind === "opened"
            ? recent.flatMap((id) => {
                const note = get(id);
                return note ? [{ note: summaryOf(note), at: now }] : [];
              })
            : [];
        return json({ kind, items });
      },
    ],
    [
      "GET",
      "/tags",
      () => {
        const counts = new Map<string, number>();
        for (const note of allNotes()) {
          for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
        const items = [...counts].map(([name, count]) => ({
          name: name.toLowerCase(),
          display: name,
          count,
          children: [],
        }));
        return json({ items });
      },
    ],
    [
      "GET",
      "/notes",
      (request) => {
        let items = allNotes();
        if (request.query.get("favorite") === "true") items = items.filter((note) => note.favorite);
        const type = request.query.get("type");
        if (type) items = items.filter((note) => note.type === type);
        const tag = request.query.get("tag");
        if (tag) items = items.filter((note) => note.tags.includes(tag));
        if (request.query.get("sort") === "title") {
          items.sort((a, b) => a.title.localeCompare(b.title));
        }
        return json({ items: items.map(summaryOf), next_cursor: null });
      },
    ],
    [
      "POST",
      "/notes",
      (request) => {
        const title = text(request, "title") ?? "Untitled";
        const folder = text(request, "folder");
        let path = text(request, "path") ?? `${folder ? `${folder}/` : ""}${title}.md`;
        if (pathTaken(path)) {
          if (request.query.get("on_conflict") !== "rename") {
            return problem(409, "path_exists", "A note already exists at this path.");
          }
          const base = path.replace(/\.md$/i, "");
          let n = 1;
          while (pathTaken(`${base} ${String(n)}.md`)) n += 1;
          path = `${base} ${String(n)}.md`;
        }
        // As the API does: frontmatter values are stamped into the given text.
        const values = (field(request, "frontmatter") ?? {}) as Record<string, unknown>;
        const given = text(request, "content");
        const content =
          given === undefined
            ? withFrontmatter("", { title, type: "note", ...values })
            : withFrontmatter(given, values);
        return json(store(build(nextId("b"), path, content)), 201);
      },
    ],
    [
      "GET",
      "/notes/resolve",
      (request) => {
        const link = (request.query.get("link") ?? "").split("#")[0]?.toLowerCase();
        const found = allNotes().find((note) => note.title.toLowerCase() === link);
        return json(
          found
            ? {
                resolved: true,
                kind: "note",
                id: found.id,
                path: found.path,
                fragment: null,
                suggestions: [],
              }
            : { resolved: false, suggestions: [] },
        );
      },
    ],
    [
      "GET",
      "/notes/:id",
      (_request, { id = "" }) => {
        const note = get(id);
        return note ? json(note) : notFound();
      },
    ],
    [
      "PUT",
      "/notes/:id",
      (request, { id = "" }) => {
        const current = get(id);
        if (!current) return notFound();
        const base = text(request, "base_revision") ?? "";
        if (base !== current.revision) return conflict(current, base);
        return json(store(build(id, current.path, text(request, "content") ?? "", current)));
      },
    ],
    [
      "PATCH",
      "/notes/:id/metadata",
      (request, { id = "" }) => {
        const current = get(id);
        if (!current) return notFound();
        const base = text(request, "base_revision") ?? "";
        if (base !== current.revision) return conflict(current, base);
        // A merge patch on the YAML: other keys keep their lines.
        const patch = (field(request, "patch") ?? {}) as Record<string, unknown>;
        const content = withFrontmatter(current.content, patch);
        return json(store(build(id, current.path, content, current)));
      },
    ],
    [
      "POST",
      "/notes/:id/move",
      (request, { id = "" }) => {
        const current = get(id);
        if (!current) return notFound();
        const base = text(request, "base_revision") ?? "";
        if (base !== current.revision) return conflict(current, base);
        const moved = store(
          build(id, text(request, "new_path") ?? current.path, current.content, current),
        );
        return json({ note: moved, updated_sources: [] });
      },
    ],
    [
      "POST",
      "/notes/:id/duplicate",
      (_request, { id = "" }) => {
        const current = get(id);
        if (!current) return notFound();
        const path = current.path.replace(/\.md$/, " 1.md");
        return json(store(build(nextId("d"), path, current.content)), 201);
      },
    ],
    [
      "DELETE",
      "/notes/:id",
      (_request, { id = "" }) => {
        const current = get(id);
        if (!current) return notFound();
        notes.delete(current.id);
        return trashItem("note", current.id, current.path);
      },
    ],
    [
      "POST",
      "/notes/:id/opened",
      (_request, { id = "" }) => {
        const index = recent.indexOf(id);
        if (index >= 0) recent.splice(index, 1);
        recent.unshift(id);
        return { status: 204, body: null, contentType: "application/json" };
      },
    ],
    ["GET", "/notes/:id/backlinks", () => json({ items: [], total: 0 })],
    ["GET", "/notes/:id/related", () => json({ items: [] })],
    [
      "GET",
      "/notes/:id/revisions",
      (_request, { id = "" }) => {
        const entry = notes.get(id);
        if (!entry) return notFound();
        const items = [...entry.history].reverse().map((item) => revisionInfo(entry, item));
        return json({ items, next_cursor: null });
      },
    ],
    [
      "GET",
      "/notes/:id/revisions/diff",
      (request, { id = "" }) => {
        const entry = notes.get(id);
        const from = entry?.history.find((h) => h.version === Number(request.query.get("from")));
        const toParam = request.query.get("to");
        const to = toParam
          ? entry?.history.find((h) => h.version === Number(toParam))
          : entry?.history.at(-1);
        if (!from || !to) return notFound();
        const mark = { equal: " ", insert: "+", delete: "-" } as const;
        const unified = [
          `--- v${String(from.version)}`,
          `+++ v${String(to.version)}`,
          "@@ -1 +1 @@",
          ...diffLines(from.content, to.content).map((line) => `${mark[line.kind]}${line.text}`),
        ].join("\n");
        return json({
          from_version: from.version,
          to_version: toParam ? to.version : null,
          unified,
          ops: [],
        });
      },
    ],
    [
      "GET",
      "/notes/:id/revisions/:version",
      (_request, { id = "", version }) => {
        const entry = notes.get(id);
        const item = entry?.history.find((h) => h.version === Number(version));
        if (!entry || !item) return notFound();
        return json({ ...revisionInfo(entry, item), content: item.content });
      },
    ],
    [
      "PATCH",
      "/notes/:id/revisions/:version",
      (request, { id = "", version }) => {
        const entry = notes.get(id);
        const item = entry?.history.find((h) => h.version === Number(version));
        if (!entry || !item) return notFound();
        item.name = text(request, "name") ?? null;
        return json(revisionInfo(entry, item));
      },
    ],
    [
      "POST",
      "/notes/:id/revisions/:version/restore",
      (request, { id = "", version }) => {
        const entry = notes.get(id);
        const item = entry?.history.find((h) => h.version === Number(version));
        if (!entry || !item) return notFound();
        const base = text(request, "base_revision") ?? "";
        if (base !== entry.note.revision) return conflict(entry.note, base);
        return json(store(build(id, entry.note.path, item.content, entry.note)));
      },
    ],
    [
      "POST",
      "/folders",
      (request) => {
        const path = text(request, "path") ?? "";
        folders.add(path);
        return json({ path, name: path.split("/").at(-1) ?? path }, 201);
      },
    ],
    [
      "POST",
      "/folders/move",
      (request) => {
        const from = text(request, "path") ?? "";
        const to = text(request, "new_path") ?? "";
        const inside = (path: string) => path === from || path.startsWith(`${from}/`);
        for (const folder of [...folders]) {
          if (inside(folder)) {
            folders.delete(folder);
            folders.add(to + folder.slice(from.length));
          }
        }
        let moved = 0;
        for (const note of allNotes()) {
          if (inside(note.path)) {
            moved += 1;
            store(build(note.id, to + note.path.slice(from.length), note.content, note));
          }
        }
        return json({ path: to, moved_notes: moved, moved_attachments: 0, updated_sources: [] });
      },
    ],
    [
      "DELETE",
      "/folders",
      (request) => {
        const path = request.query.get("path") ?? "";
        const inside = (item: string) => item === path || item.startsWith(`${path}/`);
        for (const folder of [...folders]) if (inside(folder)) folders.delete(folder);
        for (const note of allNotes()) if (inside(note.path)) notes.delete(note.id);
        return trashItem("folder", null, path);
      },
    ],
    ["GET", "/attachments", () => json({ items: attachments, next_cursor: null })],
    [
      "POST",
      "/attachments",
      (request) => {
        const file = request.file ?? {
          name: "upload.bin",
          type: "application/octet-stream",
          size: 0,
        };
        const attachment = {
          id: nextId("f"),
          path: `Attachments/${file.name}`,
          mime_type: file.type,
          size_bytes: file.size,
          embed: `![[${file.name}]]`,
        };
        attachments.push({ ...attachment, created_at: now } as unknown as AttachmentInfo);
        return json(attachment, 201);
      },
    ],
    [
      "GET",
      "/prompts",
      (request) => {
        let items = allNotes().filter((note) => note.type === "prompt");
        const q = request.query.get("q")?.toLowerCase();
        if (q) items = items.filter((note) => note.title.toLowerCase().includes(q));
        if (request.query.get("favorite") === "true") items = items.filter((note) => note.favorite);
        const category = request.query.get("category");
        if (category) items = items.filter((note) => note.frontmatter.category === category);
        const tag = request.query.get("tag");
        if (tag) items = items.filter((note) => note.tags.includes(tag));
        if (request.query.get("sort") === "title") {
          items.sort((a, b) => a.title.localeCompare(b.title));
        }
        return json({
          items: items.map((note) => {
            const detail = promptDetail(note);
            return {
              note: summaryOf(note),
              description: detail.description,
              category: detail.category,
              model: detail.model,
              stats: detail.stats,
            };
          }),
          next_cursor: null,
        });
      },
    ],
    [
      "GET",
      "/prompts/facets",
      () => {
        const prompts = allNotes().filter((note) => note.type === "prompt");
        const count = (values: string[]) =>
          [...new Set(values)].map((name) => ({
            name,
            count: values.filter((value) => value === name).length,
          }));
        return json({
          categories: count(
            prompts.flatMap((note) =>
              typeof note.frontmatter.category === "string" ? [note.frontmatter.category] : [],
            ),
          ),
          tags: count(prompts.flatMap((note) => note.tags)),
          models: [],
          total: prompts.length,
        });
      },
    ],
    [
      "GET",
      "/prompts/:id",
      (_request, { id = "" }) => {
        const note = get(id);
        return note?.type === "prompt" ? json(promptDetail(note)) : notFound();
      },
    ],
    [
      "POST",
      "/prompts/:id/usage",
      (request, { id = "" }) => {
        const stats = { ...statsFor(id) };
        stats.uses += 1;
        if (field(request, "action") === "copy") stats.copies += 1;
        else stats.exports += 1;
        stats.last_used_at = now;
        usage.set(id, stats);
        return json(stats);
      },
    ],
  ];

  const compiled = routes.map(([method, pattern, handler]) => {
    const names: string[] = [];
    const source = pattern.replace(/:(\w+)/g, (_match, name: string) => {
      names.push(name);
      return "([^/]+)";
    });
    return { method, regex: new RegExp(`^${source}$`), names, handler };
  });

  return {
    /** Answer a request, or null when the model has no such endpoint. */
    handle(request: ModelRequest): ModelResponse | null {
      for (const route of compiled) {
        if (route.method !== request.method) continue;
        const match = route.regex.exec(request.path);
        if (!match) continue;
        const params: Record<string, string> = {};
        route.names.forEach((name, index) => {
          params[name] = decodeURIComponent(match[index + 1] ?? "");
        });
        return route.handler(request, params);
      }
      return null;
    },
    notes,
    folders,
    attachments,
    get,
    externalEdit,
    get preferences() {
      return preferences;
    },
  };
}

export type VaultModel = ReturnType<typeof createVaultModel>;
