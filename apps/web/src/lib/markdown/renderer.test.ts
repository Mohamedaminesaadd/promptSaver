import { describe, expect, it } from "vitest";

import { splitFrontmatter } from "./frontmatter";
import { renderMarkdown } from "./renderer";
import { sanitizeHtml, sanitizeToFragment } from "./sanitize";
import { tagKey } from "./syntax";

function render(source: string, env: Parameters<typeof renderMarkdown>[1] = {}) {
  const container = document.createElement("div");
  container.append(sanitizeToFragment(renderMarkdown(source, env)));
  return container;
}

interface SpecFixture {
  tags: { name: string; display: string; source: string }[];
  links: { kind: string; target: string; fragment: string | null; display: string | null }[];
  tasks: { text: string; checked: boolean }[];
  headings: { text: string; anchor: string; level: number }[];
}

// The fixtures the backend parser is tested against (apps/api/tests/unit/test_markdown.py).
const sources = import.meta.glob<string>("../../../../../packages/markdown-spec/fixtures/*.md", {
  eager: true,
  query: "?raw",
  import: "default",
});
const expectations = import.meta.glob<SpecFixture>(
  "../../../../../packages/markdown-spec/fixtures/*.json",
  { eager: true, import: "default" },
);

describe("preview follows the backend's syntax conventions", () => {
  const names = Object.keys(sources).map((path) => path.replace(/^.*\/|\.md$/g, ""));
  it("finds the shared fixtures", () => {
    expect(names.length).toBeGreaterThanOrEqual(6);
  });

  for (const name of names) {
    const source = Object.entries(sources).find(([path]) => path.endsWith(`/${name}.md`))?.[1];
    const expected = Object.entries(expectations).find(([path]) =>
      path.endsWith(`/${name}.json`),
    )?.[1];
    if (source === undefined || expected === undefined) continue;

    it(`${name}: same tags, links, tasks and heading anchors`, () => {
      const view = render(splitFrontmatter(source).body);

      const inlineTags = expected.tags.filter((tag) => tag.source === "inline");
      const renderedTags = [...view.querySelectorAll<HTMLElement>(".md-tag")].map((node) =>
        tagKey(node.dataset.tag ?? ""),
      );
      expect([...new Set(renderedTags)].sort()).toEqual(
        [...new Set(inlineTags.map((tag) => tag.name))].sort(),
      );

      // Links to a heading of the same note are not indexed as links.
      const wikilinks = view.querySelectorAll(
        'a[data-wikilink]:not(.md-embed-note):not([href^="#"])',
      );
      expect(wikilinks.length).toBe(expected.links.filter((l) => l.kind === "wikilink").length);
      if (!expected.links.some((link) => link.kind === "markdown")) {
        const embeds = view.querySelectorAll(
          ".md-embed-note, .md-embed-image, .md-embed-file, .md-embed-missing",
        );
        expect(embeds.length).toBe(expected.links.filter((l) => l.kind === "embed").length);
      }

      const tasks = view.querySelectorAll<HTMLInputElement>("input.md-task-checkbox");
      expect([...tasks].map((task) => task.checked)).toEqual(expected.tasks.map((t) => t.checked));

      const ids = [...view.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((node) => node.id);
      expect(ids).toEqual(expected.headings.map((heading) => heading.anchor));
    });
  }
});

describe("Markdown preview", () => {
  it("renders GFM tables, strikethrough, task lists and code blocks", () => {
    const view = render(
      "| a | b |\n| - | - |\n| 1 | 2 |\n\n~~old~~\n\n- [x] done\n- [ ] todo\n\n```js\nconst x = 1;\n```\n",
    );
    expect(view.querySelector("table td")).toHaveTextContent("1");
    expect(view.querySelector("s, del")).toHaveTextContent("old");
    expect(view.querySelectorAll("input[type=checkbox]")).toHaveLength(2);
    expect(view.querySelector("input[type=checkbox]")).toBeDisabled();
    expect(view.querySelector("pre code")).toHaveAttribute("data-language", "js");
    // Code blocks may scroll sideways, so the keyboard can reach them.
    expect(view.querySelector("pre")).toHaveAttribute("tabindex", "0");
  });

  it("links wikilinks through the server resolver and keeps headings local", () => {
    const view = render("See [[Other note#Part|the part]] and [[#Local]].", { sourceId: "n1" });
    const [other, local] = view.querySelectorAll("a");
    expect(other).toHaveTextContent("the part");
    expect(other?.getAttribute("href")).toBe("/vault/open?link=Other+note%23Part&from=n1");
    expect(local?.getAttribute("href")).toBe("#local");
  });

  it("shows embedded images through the attachment resolver", () => {
    const view = render("![[chart.png]] ![[missing.png]]", {
      resolveAttachment: (target) =>
        target === "chart.png" ? "/api/v1/attachments/a1/content" : null,
    });
    expect(view.querySelector("img")).toHaveAttribute("src", "/api/v1/attachments/a1/content");
    expect(view.querySelector(".md-embed-missing")).toHaveTextContent("Missing image: missing.png");
  });

  it("renders callouts", () => {
    const view = render("> [!warning] Careful\n> Body");
    expect(view.querySelector(".md-callout-title")).toHaveTextContent("Careful");
  });
});

describe("preview sanitizer (XSS corpus)", () => {
  const corpus = [
    "<script>alert(1)</script>",
    '<img src="x" onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    "[x](javascript:alert(1))",
    "[x]( JaVaScRiPt:alert(1))",
    "[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
    '<iframe src="https://evil.test"></iframe>',
    '<svg onload="alert(1)"><circle /></svg>',
    '<div style="background:url(javascript:alert(1))">x</div>',
    '<form action="https://evil.test"><button>go</button></form>',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    "![x](javascript:alert(1))",
    '<a href="https://ok.test" onclick="alert(1)">ok</a>',
  ];

  for (const input of corpus) {
    it(`neutralizes ${input.slice(0, 48)}`, () => {
      // Raw HTML is escaped by the renderer; the sanitizer is a second wall for both.
      for (const html of [renderMarkdown(input), input]) {
        const container = document.createElement("div");
        container.innerHTML = sanitizeHtml(html);
        expect(
          container.querySelector("script, iframe, svg, math, form, button, style"),
        ).toBeNull();
        for (const element of container.querySelectorAll("*")) {
          for (const attribute of element.attributes) {
            expect(attribute.name).not.toMatch(/^on/i);
            expect(attribute.name).not.toBe("style");
            if (["href", "src", "xlink:href"].includes(attribute.name)) {
              expect(attribute.value.trim()).not.toMatch(/^(?:javascript|data|vbscript):/i);
            }
          }
        }
      }
    });
  }

  it("opens external links safely in a new tab", () => {
    const view = render("[site](https://example.org/page)");
    const link = view.querySelector("a");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
  });

  it("blocks external images unless allowed", () => {
    const html = renderMarkdown("![logo](https://cdn.example.org/logo.png)");
    const blocked = document.createElement("div");
    blocked.append(sanitizeToFragment(html));
    expect(blocked.querySelector("img")).toBeNull();
    expect(blocked.querySelector(".md-blocked-image")).toHaveTextContent(
      "External image blocked (cdn.example.org)",
    );

    const allowed = document.createElement("div");
    allowed.append(sanitizeToFragment(html, { allowExternalImages: true }));
    expect(allowed.querySelector("img")).toHaveAttribute("src", "https://cdn.example.org/logo.png");
    expect(allowed.querySelector("img")).toHaveAttribute("referrerpolicy", "no-referrer");
  });
});
