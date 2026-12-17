import { describe, expect, it, vi } from "vitest";

import { z } from "./zod";

describe("zod configuration", () => {
  it("never compiles code at runtime (the CSP forbids eval)", () => {
    expect(z.config().jitless).toBe(true);
    const FunctionSpy = vi.spyOn(globalThis, "Function");
    const schema = z.object({ name: z.string().min(1) });
    expect(schema.safeParse({ name: "x" }).success).toBe(true);
    expect(FunctionSpy).not.toHaveBeenCalled();
    FunctionSpy.mockRestore();
  });
});
