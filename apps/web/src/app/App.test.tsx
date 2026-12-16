import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithProviders } from "@/test/utils";

import { App } from "./App";

describe("App", () => {
  it("renders the shell and the dashboard", async () => {
    renderWithProviders(<App />);

    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(sidebar).getByRole("link", { name: "System status" })).toBeInTheDocument();
    expect(document.title).toBe("Dashboard · PromptOS");
  });
});
