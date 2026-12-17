import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { healthBody, jsonResponse, mockFetch, readinessBody, renderRoute } from "@/test/utils";

describe("System status page", () => {
  it("shows live API status and every readiness check", async () => {
    mockFetch({
      "/api/v1/health": () => jsonResponse(healthBody({ version: "0.1.0" })),
      "/api/v1/health/ready": () => jsonResponse(readinessBody()),
    });

    renderRoute("/system");

    expect(await screen.findByLabelText("Loading API status")).toBeInTheDocument();
    expect(await screen.findByText("Online")).toBeInTheDocument();
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    expect(await screen.findByText("Ready")).toBeInTheDocument();

    const list = screen.getByRole("list", { name: "Readiness checks" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(within(list).getByText("Database")).toBeInTheDocument();
    expect(within(list).getByText("Background worker")).toBeInTheDocument();
  });

  it("explains a failing readiness check", async () => {
    mockFetch({
      "/api/v1/health": () => jsonResponse(healthBody()),
      "/api/v1/health/ready": () =>
        jsonResponse(
          readinessBody({
            migrations: { status: "fail", detail: "No migrations applied (run `make migrate`)." },
          }),
          503,
        ),
    });

    renderRoute("/system");

    expect(await screen.findByText("Not ready")).toBeInTheDocument();
    expect(screen.getByText("1 required check failing")).toBeInTheDocument();
    expect(screen.getByText("No migrations applied (run `make migrate`).")).toBeInTheDocument();
  });

  it("shows an error state when the API is unreachable", async () => {
    mockFetch({
      "/api/v1/health": () => {
        throw new TypeError("Failed to fetch");
      },
      "/api/v1/health/ready": () => {
        throw new TypeError("Failed to fetch");
      },
    });

    renderRoute("/system");

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Cannot reach the PromptOS API")).toBeInTheDocument();
    expect(within(alert).getByText(/network error/)).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
