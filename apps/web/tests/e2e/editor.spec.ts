import type { Page } from "@playwright/test";

import type { Note } from "../../src/types/api";
import type { VaultModel } from "../../src/test/vault-model";

import {
  expect,
  expectNoHorizontalOverflow,
  MOD,
  screenshotPath,
  test,
  THEMES,
  useTheme,
} from "./support/app";
import { scan } from "./support/axe";

/*
 * Phase 4 workflows in a real browser: creating and editing a note, autosave, reload
 * persistence, a conflict between two tabs, the preview's sanitizing, and the prompt
 * library. The API is the in-memory vault model shared by every tab of the test.
 */

/** A note created directly in the model (as another device would). */
function createNote(vault: VaultModel, path: string, content: string): Note {
  const response = vault.handle({
    method: "POST",
    path: "/notes",
    query: new URLSearchParams(),
    body: { path, content },
  });
  if (response?.status !== 201) throw new Error("note not created");
  return response.body as Note;
}

/** A 1×1 PNG. */
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const PROMPT = [
  "---",
  "type: prompt",
  "category: Writing",
  "tags: [summary]",
  "description: Turn notes into a short summary",
  "---",
  "# Summarize notes",
  "",
  "```prompt",
  "Summarize {{topic}} in a {{tone}} tone.",
  "```",
  "",
].join("\n");

async function openNote(page: Page, id: string) {
  await page.goto(`/vault/notes/${id}`);
  await expect(page.getByTestId("note-editor")).toBeVisible();
  await expect(page.locator(".cm-content")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function saveStatus(page: Page) {
  return page.getByTestId("editor-status").locator("[data-save-status]");
}

async function typeAtEnd(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.type(text);
}

function editorText(page: Page) {
  return page.locator(".cm-content");
}

test.describe("Note editor", () => {
  test("creates a note, autosaves it and keeps it after a reload", async ({ page, vault }) => {
    await page.goto("/vault");
    await expect(page.getByRole("heading", { level: 1, name: "Vault" })).toBeVisible();
    await page.keyboard.press(`${MOD}+K`);
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("New note");
    await palette.getByRole("option", { name: /New note/ }).click();

    await expect(page).toHaveURL(/\/vault\/notes\/[^/]+$/);
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Untitled");
    const id = new URL(page.url()).pathname.split("/").at(-1) ?? "";

    await typeAtEnd(page, "# Plan\n\nWrite the summary.");
    await expect(saveStatus(page)).toHaveAttribute("data-save-status", "saved", {
      timeout: 15_000,
    });
    expect(vault.get(id)?.content).toContain("Write the summary.");

    await page.reload();
    await expect(page.getByTestId("note-editor")).toBeVisible();
    await expect(editorText(page)).toContainText("Write the summary.");
    await expect(saveStatus(page)).toHaveAttribute("data-save-status", "saved");
  });

  test("saves at once with Ctrl+S and shows the words and reading time", async ({
    page,
    vault,
  }) => {
    const note = createNote(vault, "Journal.md", "# Journal\n\nOne two three.\n");
    await openNote(page, note.id);
    await typeAtEnd(page, "\nFour five.");
    await page.keyboard.press(`${MOD}+S`);
    await expect(saveStatus(page)).toHaveAttribute("data-save-status", "saved");
    expect(vault.get(note.id)?.content).toBe("# Journal\n\nOne two three.\n\nFour five.");
    await expect(page.getByTestId("editor-status")).toContainText("6 words");
    await expect(page.getByTestId("editor-status")).toContainText("1 min read");
  });

  test("renders the preview without running scripts or dangerous links", async ({
    page,
    vault,
  }) => {
    const note = createNote(
      vault,
      "Unsafe.md",
      [
        "# Unsafe",
        "",
        '<img src="x" onerror="window.__xss = 1">',
        "",
        "[click](javascript:window.__xss=2)",
        "",
        "[site](https://example.com)",
        "",
        "- [x] done",
        "",
      ].join("\n"),
    );
    await openNote(page, note.id);
    await page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: /Preview/ })
      .click();
    const preview = page.getByTestId("markdown-view");
    await expect(preview.getByRole("heading", { level: 1, name: "Unsafe" })).toBeVisible();
    await expect(preview.locator("[onerror], [onclick], script")).toHaveCount(0);
    await expect(preview.locator('a[href^="javascript:"]')).toHaveCount(0);
    await expect(preview.getByRole("link", { name: "site" })).toHaveAttribute("rel", /noopener/);
    await expect(preview.getByRole("checkbox")).toBeChecked();
    expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  });

  test("two tabs: the losing save gets a conflict and keeps its text", async ({
    page,
    context,
    vault,
    pageProblems,
  }) => {
    const note = createNote(vault, "Shared.md", "# Shared\n\nStart.\n");
    const other = await context.newPage();
    await openNote(page, note.id);
    await openNote(other, note.id);

    await typeAtEnd(page, "\nFrom the first tab.");
    await page.keyboard.press(`${MOD}+S`);
    await expect(saveStatus(page)).toHaveAttribute("data-save-status", "saved");

    await typeAtEnd(other, "\nFrom the second tab.");
    await other.keyboard.press(`${MOD}+S`);
    const dialog = other.getByRole("dialog", { name: "This note changed somewhere else" });
    await expect(dialog).toBeVisible();
    await expect(saveStatus(other)).toHaveAttribute("data-save-status", "conflict");

    // Nothing was replaced: the second tab still has its text, the server has the first.
    await expect(editorText(other)).toContainText("From the second tab.");
    await expect(editorText(other)).not.toContainText("From the first tab.");
    expect(vault.get(note.id)?.content).toContain("From the first tab.");
    expect(vault.get(note.id)?.content).not.toContain("From the second tab.");

    // The browser logs the expected 409 answer; nothing else may be reported.
    pageProblems.splice(
      0,
      pageProblems.length,
      ...pageProblems.filter((problem) => !problem.includes("status of 409")),
    );

    await dialog.getByRole("tab", { name: "Server version" }).click();
    await expect(dialog.getByRole("tabpanel")).toContainText("From the first tab.");

    await dialog.getByRole("button", { name: "Save mine as a new note" }).click();
    await expect(dialog).toBeHidden();
    const copies = [...vault.notes.values()].filter((entry) =>
      entry.note.path.startsWith("Shared (conflict"),
    );
    expect(copies).toHaveLength(1);
    expect(copies[0]?.note.content).toContain("From the second tab.");
    expect(vault.get(note.id)?.content).toContain("From the first tab.");
  });

  test("uploads an image, embeds it and shows it in the preview", async ({ page, vault }) => {
    const note = createNote(vault, "Diagram.md", "# Diagram\n\n");
    await openNote(page, note.id);
    await page.locator(".cm-content").click();
    await page.keyboard.press(`${MOD}+End`);
    await page.getByRole("button", { name: "Insert image or file" }).click();
    const dialog = page.getByRole("dialog", { name: "Insert attachment" });
    await expect(dialog).toBeVisible();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "diagram.png",
      mimeType: "image/png",
      buffer: Buffer.from(PNG_1PX, "base64"),
    });
    await expect(dialog).toBeHidden();
    await expect(editorText(page)).toContainText("![[diagram.png]]");
    expect(vault.attachments.map((item) => item.path)).toEqual(["Attachments/diagram.png"]);

    await page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: /Preview/ })
      .click();
    const image = page.getByTestId("markdown-view").getByRole("img");
    await expect(image).toHaveAttribute("src", /\/api\/v1\/attachments\/[^/]+\/content$/);
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(1);
    await expect(saveStatus(page)).toHaveAttribute("data-save-status", "saved", {
      timeout: 15_000,
    });
    expect(vault.get(note.id)?.content).toContain("![[diagram.png]]");
  });

  test("edits a property through the inspector", async ({ page, vault, breakpoint }) => {
    const note = createNote(vault, "Tasks.md", "---\nstatus: draft\n---\n# Tasks\n");
    await openNote(page, note.id);
    if (breakpoint.width < 1280) {
      await page.getByRole("button", { name: "Show inspector" }).click();
    }
    const inspector = page.getByTestId("note-inspector");
    await inspector.getByRole("switch", { name: "Favorite" }).click();
    await expect(inspector.getByRole("switch", { name: "Favorite" })).toBeChecked();
    const content = vault.get(note.id)?.content ?? "";
    expect(content).toContain("favorite: true");
    expect(content).toContain("status: draft");
  });
});

test.describe("Prompt library", () => {
  test("fills the variables of a prompt and copies the result", async ({
    page,
    context,
    vault,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const note = createNote(vault, "Prompts/Summarize notes.md", PROMPT);
    await page.goto("/prompts");
    await page.getByRole("link", { name: /Summarize notes/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Summarize notes" })).toBeVisible();

    const rendered = page.getByLabel("Rendered prompt");
    await expect(rendered).toHaveText("Summarize {{topic}} in a {{tone}} tone.");
    await page.getByRole("button", { name: "Copy prompt" }).click();
    await expect(page.getByText("Required.")).toBeVisible();

    await page.getByRole("textbox", { name: /^topic/ }).fill("the weekly meeting");
    await page.getByRole("textbox", { name: /^tone/ }).fill("calm");
    await expect(rendered).toHaveText("Summarize the weekly meeting in a calm tone.");
    await page.getByRole("button", { name: "Copy prompt" }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("Summarize the weekly meeting in a calm tone.");
    await expect(page.getByText("Uses").locator("xpath=following-sibling::dd")).toHaveText("1");
    // Usage is recorded by the API, never in the note.
    expect(vault.get(note.id)?.content).toBe(PROMPT);
    await expect(page.getByText(/arrives with the AI assistant \(Phase 9\)/)).toBeVisible();
  });

  test("creates a prompt from the library", async ({ page, vault }) => {
    await page.goto("/prompts");
    await expect(page.getByText("No prompts yet")).toBeVisible();
    await page.getByRole("button", { name: "New prompt" }).first().click();
    await expect(page).toHaveURL(/\/vault\/notes\//);
    await expect(page.getByTestId("note-editor")).toBeVisible();
    const created = [...vault.notes.values()].find((entry) =>
      entry.note.path.startsWith("Prompts/"),
    );
    expect(created?.note.type).toBe("prompt");
    expect(created?.note.content).toContain("```prompt");
  });
});

/*
 * The new screens in both themes: a screenshot each and an axe scan
 * (test-artifacts/screenshots/<theme>/<width>/ and test-artifacts/accessibility/).
 */
for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await useTheme(page, theme);
    });

    test("note editor screen", async ({ page, vault, breakpoint }) => {
      const note = createNote(
        vault,
        "Projects/Launch plan.md",
        [
          "---",
          "tags: [project, launch]",
          "status: active",
          "---",
          "# Launch plan",
          "",
          "Goals for the **first release**, with a [[Prompt template]] link.",
          "",
          "- [x] Write the announcement",
          "- [ ] Record the demo",
          "",
          "```ts",
          'const release = "1.0";',
          "```",
          "",
        ].join("\n"),
      );
      await openNote(page, note.id);
      if (breakpoint.width >= 768) {
        await page
          .getByRole("group", { name: "View" })
          .getByRole("button", { name: /Split|Preview/ })
          .first()
          .click();
        await expect(page.getByTestId("markdown-view")).toBeVisible();
      }
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "note-editor"),
        animations: "disabled",
      });
      await scan(page, breakpoint.width, theme, "note-editor");
    });

    test("prompt screens", async ({ page, vault, breakpoint }) => {
      const note = createNote(vault, "Prompts/Summarize notes.md", PROMPT);
      await page.goto("/prompts");
      await expect(page.getByRole("list", { name: "Prompts" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "prompt-library"),
        fullPage: true,
        animations: "disabled",
      });
      await scan(page, breakpoint.width, theme, "prompt-library");

      await page.goto(`/prompts/${note.id}`);
      await expect(page.getByRole("heading", { level: 1, name: "Summarize notes" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "prompt-detail"),
        fullPage: true,
        animations: "disabled",
      });
      await scan(page, breakpoint.width, theme, "prompt-detail");
    });
  });
}
