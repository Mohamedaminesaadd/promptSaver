import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import { ARTIFACTS_DIR } from "./app";

/** Each run starts from empty artifact folders, so they always describe the last run. */
export default function globalSetup() {
  for (const folder of ["screenshots", "accessibility"]) {
    const target = path.join(ARTIFACTS_DIR, folder);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
  }
}
