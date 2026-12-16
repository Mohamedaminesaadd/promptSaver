import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Panel } from "./Panel";

describe("Panel", () => {
  it("is a region named by its title", () => {
    render(
      <Panel
        title="Readiness"
        description="Checks"
        actions={<button type="button">Refresh</button>}
      >
        Body
      </Panel>,
    );
    const region = screen.getByRole("region", { name: "Readiness" });
    expect(region).toHaveTextContent("Checks");
    expect(screen.getByRole("heading", { level: 2, name: "Readiness" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });

  it("supports nested heading levels and a footer", () => {
    render(
      <Panel title="Details" headingLevel={3} footer="Updated just now">
        Body
      </Panel>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Details" })).toBeInTheDocument();
    expect(screen.getByText("Updated just now")).toBeInTheDocument();
  });
});
