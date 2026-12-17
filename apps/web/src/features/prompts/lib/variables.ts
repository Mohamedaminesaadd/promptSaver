/**
 * Prompt documents (PROJECT_SPECIFICATION.md §6.7), the browser side of
 * apps/api/app/markdown/prompts.py. Both are tested against
 * packages/markdown-spec/fixtures/prompts, so the live preview renders exactly what the
 * server's render endpoint would.
 */

export type VariableType = "text" | "multiline" | "number" | "select";
export const VARIABLE_TYPES: readonly VariableType[] = ["text", "multiline", "number", "select"];

export interface PromptVariableSpec {
  name: string;
  type: VariableType;
  default: string | null;
  description: string | null;
  required: boolean;
  options: string[];
}

export interface ParsedPrompt {
  text: string;
  fromBlock: boolean;
  variables: PromptVariableSpec[];
  warnings: string[];
}

export interface RenderResult {
  rendered: string;
  missing: string[];
  invalid: { name: string; message: string }[];
}

export const NAME_PATTERN = "[A-Za-z_][A-Za-z0-9_]*";
const NAME = new RegExp(`^${NAME_PATTERN}$`);
const tokenPattern = () =>
  new RegExp(`(\\\\\\{\\{)|\\{\\{[ \\t]*(${NAME_PATTERN})[ \\t]*\\}\\}`, "g");
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})[ \t]*([^\n]*?)[ \t]*$/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const MAX_OPTIONS = 200;
const MAX_TEXT = 10_000;

function stripEnd(value: string, char: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === char) end -= 1;
  return value.slice(0, end);
}

function leadingSpaces(value: string): number {
  let count = 0;
  while (value[count] === " ") count += 1;
  return count;
}

/** The prompt part of a note body: the first ```prompt block, or the whole body. */
export function promptText(body: string): { text: string; fromBlock: boolean } {
  const lines = body.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const match = FENCE_OPEN.exec(stripEnd(lines[index] ?? "", "\r"));
    if (!match) continue;
    const indent = match[1]?.length ?? 0;
    const fence = match[2] ?? "";
    const info = match[3] ?? "";
    const char = fence[0] ?? "`";
    if (char === "`" && info.includes("`")) continue;
    if (info.trim().split(/\s+/)[0] !== "prompt") continue;
    const content: string[] = [];
    for (const inner of lines.slice(index + 1)) {
      const stripped = stripEnd(inner, "\r");
      const spaces = leadingSpaces(stripped);
      const closing = stripped.slice(spaces);
      if (
        spaces <= 3 &&
        closing.startsWith(char.repeat(fence.length)) &&
        closing.split(char).join("").trim() === ""
      ) {
        break;
      }
      content.push(inner.slice(Math.min(indent, leadingSpaces(inner))));
    }
    return { text: content.join("\n"), fromBlock: true };
  }
  return { text: body, fromBlock: false };
}

/** Variable names in order of first appearance; escaped `\{{` is never a variable. */
export function discoverVariables(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(tokenPattern())) {
    const name = match[2];
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function scalar(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value === "string") return value.slice(0, MAX_TEXT);
  return null;
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validated entries of the frontmatter `variables:` list, keyed by name. */
export function variableMetadata(raw: unknown): {
  found: Map<string, PromptVariableSpec>;
  warnings: string[];
} {
  const warnings: string[] = [];
  const found = new Map<string, PromptVariableSpec>();
  if (raw === null || raw === undefined) return { found, warnings };
  if (!Array.isArray(raw)) {
    return { found, warnings: ["`variables` must be a list of variable definitions."] };
  }
  raw.forEach((entry: unknown, index) => {
    const position = String(index + 1);
    if (!isMapping(entry)) {
      warnings.push(`Variable #${position} is not a mapping and is ignored.`);
      return;
    }
    const name = entry.name;
    if (typeof name !== "string" || !NAME.test(name)) {
      warnings.push(`Variable #${position} has an invalid name and is ignored.`);
      return;
    }
    if (found.has(name)) {
      warnings.push(`Variable \`${name}\` is defined more than once; the first is used.`);
      return;
    }
    let kind: VariableType = "text";
    const rawType = "type" in entry ? entry.type : "text";
    if (VARIABLE_TYPES.includes(rawType as VariableType)) {
      kind = rawType as VariableType;
    } else {
      warnings.push(`Variable \`${name}\` has an unknown type; \`text\` is used.`);
    }
    let options: string[] = [];
    const rawOptions = entry.options;
    if (rawOptions !== null && rawOptions !== undefined) {
      if (Array.isArray(rawOptions)) {
        options = rawOptions
          .slice(0, MAX_OPTIONS)
          .map(scalar)
          .filter((option): option is string => option !== null);
      } else {
        warnings.push(`Variable \`${name}\`: \`options\` must be a list.`);
      }
    }
    if (kind === "select" && options.length === 0) {
      warnings.push(`Variable \`${name}\` is a select without options; \`text\` is used.`);
      kind = "text";
    }
    let fallback = scalar(entry.default);
    if (fallback !== null && kind === "number" && !NUMBER.test(fallback.trim())) {
      warnings.push(`Variable \`${name}\`: the default is not a number and is ignored.`);
      fallback = null;
    }
    if (fallback !== null && kind === "select" && !options.includes(fallback)) {
      warnings.push(`Variable \`${name}\`: the default is not one of the options.`);
      fallback = null;
    }
    const description = entry.description;
    found.set(name, {
      name,
      type: kind,
      default: fallback,
      description: typeof description === "string" ? description.slice(0, MAX_TEXT) : null,
      required: entry.required === true,
      options,
    });
  });
  return { found, warnings };
}

function plainVariable(name: string): PromptVariableSpec {
  return { name, type: "text", default: null, description: null, required: false, options: [] };
}

export function parsePrompt(body: string, frontmatter: Record<string, unknown>): ParsedPrompt {
  const part = promptText(body);
  const { found, warnings } = variableMetadata(frontmatter.variables);
  const names = discoverVariables(part.text);
  const variables = names.map((name) => found.get(name) ?? plainVariable(name));
  for (const name of found.keys()) {
    if (!names.includes(name)) {
      warnings.push(`Variable \`${name}\` is defined but not used in the prompt.`);
    }
  }
  return { text: part.text, fromBlock: part.fromBlock, variables, warnings };
}

function check(variable: PromptVariableSpec, value: string): string | null {
  if (variable.type === "number" && !NUMBER.test(value.trim())) return "Enter a number.";
  if (variable.type === "select" && !variable.options.includes(value)) {
    return "Choose one of the options.";
  }
  return null;
}

/**
 * Substitute values (or defaults). A variable without either keeps its placeholder as
 * written and is listed in `missing`; values of the wrong kind are listed in `invalid`
 * and are not substituted either.
 */
export function renderPrompt(
  text: string,
  variables: readonly PromptVariableSpec[],
  values: Readonly<Record<string, string | null | undefined>>,
): RenderResult {
  const resolved = new Map<string, string>();
  const missing: string[] = [];
  const invalid: { name: string; message: string }[] = [];
  for (const variable of variables) {
    const given = values[variable.name];
    const value = given !== null && given !== undefined && given !== "" ? given : variable.default;
    if (value === null) {
      missing.push(variable.name);
      continue;
    }
    const problem = check(variable, value);
    if (problem) {
      invalid.push({ name: variable.name, message: problem });
      continue;
    }
    resolved.set(variable.name, value);
  }
  const rendered = text.replace(tokenPattern(), (match: string, escape?: string, name?: string) => {
    if (escape) return "{{";
    return (name !== undefined ? resolved.get(name) : undefined) ?? match;
  });
  return { rendered, missing, invalid };
}

/** Required variables that have neither a value nor a default. */
export function missingRequired(
  variables: readonly PromptVariableSpec[],
  result: RenderResult,
): string[] {
  const required = new Set(variables.filter((variable) => variable.required).map((v) => v.name));
  return result.missing.filter((name) => required.has(name));
}
