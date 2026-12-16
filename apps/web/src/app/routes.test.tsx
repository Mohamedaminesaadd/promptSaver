import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { healthBody, jsonResponse, mockFetch, readinessBody, renderRoute } from "@/test/utils";

describe("router", () => {
  it("navigates from home to the system status page", async () => {
    mockFetch({
      "/api/v1/health": () => jsonResponse(healthBody()),
      "/api/v1/health/ready": () => jsonResponse(readinessBody()),
    });
    const { router } = renderRoute("/");

    const nav = screen.getByRole("navigation", { name: "Main" });
    await userEvent.click(within(nav).getByRole("link", { name: "System status" }));

    expect(router.state.location.pathname).toBe("/system");
    expect(
      await screen.findByRole("heading", { level: 1, name: "System status" }),
    ).toBeInTheDocument();
    expect(document.title).toBe("System status · PromptOS");
  });

  it("renders the not-found page for unknown routes", () => {
    renderRoute("/does/not/exist");

    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
  });
});
