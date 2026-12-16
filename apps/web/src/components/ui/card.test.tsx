import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./card";

describe("Card", () => {
  it("renders the default card on the card surface", () => {
    render(<Card data-testid="card">Body</Card>);
    const card = screen.getByTestId("card");
    expect(card).toHaveAttribute("data-variant", "default");
    expect(card).toHaveClass("bg-card", "border", "rounded-lg");
  });

  it("raises the elevated variant with a floating shadow", () => {
    render(<Card variant="elevated" data-testid="card" />);
    expect(screen.getByTestId("card")).toHaveClass("bg-surface-elevated", "shadow-floating");
  });

  it("gives the interactive variant hover feedback", () => {
    render(
      <Card variant="interactive" asChild>
        <a href="/vault">Open vault</a>
      </Card>,
    );
    const link = screen.getByRole("link", { name: "Open vault" });
    expect(link).toHaveAttribute("data-variant", "interactive");
    expect(link).toHaveClass("hover:shadow-raised", "cursor-pointer");
  });

  it("tightens spacing in the compact size", () => {
    render(<Card size="compact" data-testid="card" />);
    const card = screen.getByTestId("card");
    expect(card).toHaveAttribute("data-size", "compact");
    expect(card.className).toContain("[--card-padding:--spacing(3.5)]");
  });

  it("renders the title at the requested heading level", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle as="h2">Recent notes</CardTitle>
          <CardDescription>Opened this week</CardDescription>
        </CardHeader>
        <CardContent>Nothing yet</CardContent>
      </Card>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Recent notes" })).toBeInTheDocument();
    expect(screen.getByText("Opened this week").tagName).toBe("P");
  });
});
