#!/usr/bin/env node
/**
 * Generate src/types/api.gen.ts from the FastAPI OpenAPI schema (the API contract's
 * source of truth). The schema is exported by apps/api/scripts/export_openapi.py
 * without starting a server or touching the database.
 *
 *   node scripts/gen-api.mjs           write src/types/api.gen.ts
 *   node scripts/gen-api.mjs --check   exit 1 if the committed file is out of date
 *
 * Python interpreter: $PROMPTOS_PYTHON, else apps/api/.venv (created by `make install-api`).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import openapiTS, { astToString } from "openapi-typescript";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.resolve(webDir, "../api");
const outputFile = path.join(webDir, "src/types/api.gen.ts");
const checkOnly = process.argv.includes("--check");

const HEADER = `/**
 * PromptOS API types, generated from the FastAPI OpenAPI schema.
 * Do not edit by hand: run \`npm run gen:api\` (or \`make gen-api\`) after changing the API.
 */

`;

function pythonExecutable() {
  if (process.env.PROMPTOS_PYTHON) return process.env.PROMPTOS_PYTHON;
  const venvPython =
    process.platform === "win32"
      ? path.join(apiDir, ".venv", "Scripts", "python.exe")
      : path.join(apiDir, ".venv", "bin", "python");
  if (!existsSync(venvPython)) {
    throw new Error(
      `Python virtualenv not found at ${venvPython}. Run \`make install-api\` or set PROMPTOS_PYTHON.`,
    );
  }
  return venvPython;
}

async function generate() {
  const workDir = mkdtempSync(path.join(tmpdir(), "promptos-openapi-"));
  try {
    const schemaFile = path.join(workDir, "openapi.json");
    execFileSync(
      pythonExecutable(),
      [path.join(apiDir, "scripts", "export_openapi.py"), "--output", schemaFile],
      { cwd: apiDir, stdio: ["ignore", "ignore", "inherit"] },
    );
    const schema = JSON.parse(readFileSync(schemaFile, "utf8"));
    const ast = await openapiTS(schema);
    return HEADER + astToString(ast);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

const output = await generate();
const relativeOutput = path.relative(process.cwd(), outputFile);

if (checkOnly) {
  const current = existsSync(outputFile) ? readFileSync(outputFile, "utf8") : "";
  if (current !== output) {
    console.error(`${relativeOutput} is out of date with the API. Run \`npm run gen:api\`.`);
    process.exitCode = 1;
  } else {
    console.log(`${relativeOutput} is up to date.`);
  }
} else {
  writeFileSync(outputFile, output);
  console.log(`Wrote ${relativeOutput}`);
}
