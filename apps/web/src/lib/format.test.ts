import { describe, expect, it } from "vitest";

import { formatBytes, formatCount, formatRelativeTime } from "./format";

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [512, "512 B"],
    [1536, "1.5 KB"],
    [5 * 1024 * 1024, "5 MB"],
    [150 * 1024 * 1024, "150 MB"],
    [3.25 * 1024 ** 4, "3.3 TB"],
    [-1, "—"],
    [Number.NaN, "—"],
  ])("%d → %s", (bytes, expected) => {
    expect(formatBytes(bytes, "en-US")).toBe(expected);
  });
});

describe("formatCount", () => {
  it("groups digits", () => {
    expect(formatCount(1234567, "en-US")).toBe("1,234,567");
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  it.each([
    ["2026-12-16T11:59:30Z", "30 seconds ago"],
    ["2026-12-16T11:57:00Z", "3 minutes ago"],
    ["2026-12-16T09:00:00Z", "3 hours ago"],
    ["2026-12-15T12:00:00Z", "yesterday"],
    ["2026-10-16T12:00:00Z", "2 months ago"],
    ["not a date", "—"],
  ])("%s → %s", (iso, expected) => {
    expect(formatRelativeTime(iso, now, "en-US")).toBe(expected);
  });
});
