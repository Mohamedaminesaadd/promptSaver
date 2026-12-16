import { render, screen } from "@testing-library/react";
import { FolderOpen } from "lucide-react";
import { describe, expect, it } from "vitest";

import { Button } from "@/components/ui/button";

import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("renders a titled section with its description, badge and actions", () => {
    render(
      <EmptyState
        icon={FolderOpen}
        badge={<span>Arrives in Phase 4</span>}
        title="No notes yet"
        description="Create your first note."
        primaryAction={<Button>New note</Button>}
        secondaryAction={<Button variant="outline">Import</Button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "No notes yet" })).toBeInTheDocument();
    expect(screen.getByText("Create your first note.")).toBeInTheDocument();
    expect(screen.getByText("Arrives in Phase 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import" })).toBeInTheDocument();
  });

  it("keeps the icon out of the accessibility tree", () => {
    const { container } = render(
      <EmptyState icon={FolderOpen} title="Empty" description="Nothing here." />,
    );
    expect(container.querySelector("svg")?.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("follows the page outline with headingLevel", () => {
    render(<EmptyState title="Nested" description="Inside a panel." headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3, name: "Nested" })).toBeInTheDocument();
  });

  it("drops the frame in the inline variant", () => {
    const { container, rerender } = render(<EmptyState title="A" description="B" />);
    expect(container.firstElementChild).toHaveClass("border-dashed");
    rerender(<EmptyState title="A" description="B" variant="inline" />);
    expect(container.firstElementChild).not.toHaveClass("border-dashed");
  });

  it("renders no action area without actions", () => {
    render(<EmptyState title="A" description="B" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
