import { render, screen, within } from "@testing-library/react";
import { Settings } from "lucide-react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";

import { Button } from "@/components/ui/button";

import { PageHeader } from "./PageHeader";

function renderInRouter(ui: React.ReactElement) {
  const router = createMemoryRouter([{ path: "/", element: ui }]);
  return render(<RouterProvider router={router} />);
}

describe("PageHeader", () => {
  it("renders the single h1 with description and actions", () => {
    renderInRouter(
      <PageHeader
        title="Settings"
        description="Appearance and shortcuts."
        icon={Settings}
        actions={<Button>Save</Button>}
        meta={<span>Updated today</span>}
      />,
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("Appearance and shortcuts.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByText("Updated today")).toBeInTheDocument();
  });

  it("renders an in-page breadcrumb trail ending at the current page", () => {
    renderInRouter(
      <PageHeader
        title="System status"
        breadcrumbs={[{ label: "Settings", to: "/settings" }, { label: "System status" }]}
      />,
    );
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(trail).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(within(trail).getByText("System status")).toHaveAttribute("aria-current", "page");
  });

  it("omits optional parts", () => {
    renderInRouter(<PageHeader title="Vault" />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
