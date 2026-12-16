import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "./App";

describe("App", () => {
  it("renders the shell and home page", () => {
    render(<App />);

    expect(screen.getByRole("heading", { level: 1, name: "PromptOS" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /system status/i }).length).toBeGreaterThan(0);
    expect(document.title).toBe("PromptOS");
  });
});
