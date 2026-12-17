import { describe, expect, it } from "vitest";

import {
  discoverVariables,
  missingRequired,
  parsePrompt,
  promptText,
  renderPrompt,
  type PromptVariableSpec,
} from "./variables";

interface Fixture {
  body: string;
  frontmatter_variables: unknown;
  prompt_text: string;
  from_block: boolean;
  variables: PromptVariableSpec[];
  warnings: string[];
  render_cases: {
    values: Record<string, string | null>;
    rendered: string;
    missing: string[];
    invalid: string[];
  }[];
}

// The same JSON files the Python tests read (apps/api/tests/unit/test_prompts.py).
const fixtures = import.meta.glob<Fixture>(
  "../../../../../../packages/markdown-spec/fixtures/prompts/*.json",
  { eager: true, import: "default" },
);
const names = Object.keys(fixtures).map((path) => path.replace(/^.*\/|\.json$/g, ""));
const fixtureFor = (name: string): Fixture => {
  const entry = Object.entries(fixtures).find(([path]) => path.endsWith(`/${name}.json`));
  if (!entry) throw new Error(`missing fixture ${name}`);
  return entry[1];
};

describe("prompt fixtures shared with the backend", () => {
  it("finds the fixtures", () => {
    expect(names.length).toBeGreaterThanOrEqual(4);
  });

  for (const name of names) {
    const fixture = fixtureFor(name);
    const frontmatter =
      fixture.frontmatter_variables === null ? {} : { variables: fixture.frontmatter_variables };

    it(`${name}: parses the prompt, variables and warnings`, () => {
      const parsed = parsePrompt(fixture.body, frontmatter);
      expect(parsed.text).toBe(fixture.prompt_text);
      expect(parsed.fromBlock).toBe(fixture.from_block);
      expect(parsed.variables).toEqual(fixture.variables);
      expect(parsed.warnings).toEqual(fixture.warnings);
    });

    it(`${name}: renders like the server`, () => {
      const parsed = parsePrompt(fixture.body, frontmatter);
      for (const testCase of fixture.render_cases) {
        const result = renderPrompt(parsed.text, parsed.variables, testCase.values);
        expect(result.rendered).toBe(testCase.rendered);
        expect(result.missing).toEqual(testCase.missing);
        expect(result.invalid.map((item) => item.name)).toEqual(testCase.invalid);
      }
    });
  }
});

describe("prompt variables", () => {
  it("discovers names in order, once, and ignores escapes and invalid names", () => {
    expect(discoverVariables("{{ b }} {{a}} {{b}} \\{{c}} {{1x}} {{a-b}}")).toEqual(["b", "a"]);
  });

  it("uses the first ```prompt block and dedents it", () => {
    const body = "Intro\n\n  ```prompt extra\n  Hello {{name}}\n  ```\n\nAfter";
    expect(promptText(body)).toEqual({ text: "Hello {{name}}", fromBlock: true });
  });

  it("keeps the whole body without a prompt block", () => {
    expect(promptText("```js\ncode\n```\nHi")).toEqual({
      text: "```js\ncode\n```\nHi",
      fromBlock: false,
    });
  });

  it("falls back to defaults and reports missing required variables", () => {
    const parsed = parsePrompt("{{tone}} {{topic}}", {
      variables: [
        { name: "tone", default: "friendly" },
        { name: "topic", required: true },
      ],
    });
    const result = renderPrompt(parsed.text, parsed.variables, { topic: "" });
    expect(result.rendered).toBe("friendly {{topic}}");
    expect(missingRequired(parsed.variables, result)).toEqual(["topic"]);
  });

  it("rejects values of the wrong kind without substituting them", () => {
    const parsed = parsePrompt("{{n}} {{pick}}", {
      variables: [
        { name: "n", type: "number" },
        { name: "pick", type: "select", options: ["a", "b"] },
      ],
    });
    const result = renderPrompt(parsed.text, parsed.variables, { n: "ten", pick: "c" });
    expect(result.rendered).toBe("{{n}} {{pick}}");
    expect(result.invalid).toEqual([
      { name: "n", message: "Enter a number." },
      { name: "pick", message: "Choose one of the options." },
    ]);
  });
});
