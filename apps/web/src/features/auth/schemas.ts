import { z } from "@/lib/zod";

/** Mirrors the server rule (app/core/security.py); the server stays the authority. */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1024;

const email = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .max(320, "Email addresses have at most 320 characters.")
  .regex(/^[^@\s]+@[^@\s]+$/, "Enter a valid email address.");

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
});

export const setupSchema = z
  .object({
    display_name: z
      .string()
      .trim()
      .min(1, "Enter your name.")
      .max(100, "Names have at most 100 characters."),
    email,
    password: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Use at least ${String(MIN_PASSWORD_LENGTH)} characters.`)
      .max(MAX_PASSWORD_LENGTH, `Use at most ${String(MAX_PASSWORD_LENGTH)} characters.`)
      .refine((value) => value.trim().length > 0, "Passwords may not be blank."),
    confirm_password: z.string(),
    vault_name: z
      .string()
      .trim()
      .min(1, "Name your vault.")
      .max(100, "Vault names have at most 100 characters."),
    starter_content: z.boolean(),
  })
  .refine((values) => values.password === values.confirm_password, {
    error: "The passwords do not match.",
    path: ["confirm_password"],
  });

export type LoginValues = z.infer<typeof loginSchema>;
export type SetupValues = z.infer<typeof setupSchema>;
export type FieldErrors<T> = Partial<Record<keyof T, string>>;

/** The first message for each field, ready to show next to it. */
export function fieldErrors<T>(error: z.ZodError<T>): FieldErrors<T> {
  const errors: FieldErrors<T> = {};
  for (const issue of error.issues) {
    const key = issue.path[0] as keyof T | undefined;
    if (key !== undefined && errors[key] === undefined) errors[key] = issue.message;
  }
  return errors;
}

/** The browser's IANA time zone, used for daily notes and schedules. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** A short label for this browser in the session list ("Chrome on Linux"). */
export function deviceName(userAgent: string = navigator.userAgent): string {
  const browser =
    [
      ["Edg/", "Edge"],
      ["OPR/", "Opera"],
      ["Firefox/", "Firefox"],
      ["Chrome/", "Chrome"],
      ["Safari/", "Safari"],
    ].find(([token]) => token && userAgent.includes(token))?.[1] ?? "Browser";
  const system =
    [
      ["Android", "Android"],
      ["iPhone", "iOS"],
      ["iPad", "iPadOS"],
      ["Windows", "Windows"],
      ["Mac OS X", "macOS"],
      ["CrOS", "ChromeOS"],
      ["Linux", "Linux"],
    ].find(([token]) => token && userAgent.includes(token))?.[1] ?? null;
  return system ? `${browser} on ${system}` : browser;
}
