import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatCard } from "./StatCard";

describe("StatCard", () => {
  it("shows exactly the value it is given", () => {
    render(<StatCard label="Notes" value="0" description="In this vault" />);
    expect(screen.getByText("Notes")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(screen.getByText("In this vault")).toBeInTheDocument();
  });

  it("announces the trend direction in words, not only with an arrow and color", () => {
    const { container } = render(
      <StatCard
        label="Prompts"
        value="12"
        trend={{ direction: "up", value: "3", sentiment: "positive", label: "vs last week" }}
      />,
    );
    const trend = container.querySelector("p.rounded-full");
    expect(trend).toHaveTextContent("Up 3 vs last week");
    expect(trend).toHaveClass("text-success-subtle-foreground");
  });

  it("uses the neutral style when no sentiment is given", () => {
    const { container } = render(
      <StatCard label="Tags" value="4" trend={{ direction: "flat", value: "0" }} />,
    );
    expect(container.querySelector("p.rounded-full")).toHaveClass("bg-secondary");
  });
});
