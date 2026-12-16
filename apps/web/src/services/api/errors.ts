import type { ProblemDetails } from "@/types/api";

/** Every failed API call surfaces as an ApiError (never an untyped value). */
export class ApiError extends Error {
  override readonly name = "ApiError";
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number;
  /** Stable machine-readable code (Problem Details `code`, or a client-side code). */
  readonly code: string;
  readonly problem: ProblemDetails | null;
  readonly requestId: string | null;

  constructor(
    message: string,
    status: number,
    code: string,
    problem: ProblemDetails | null = null,
    requestId: string | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.status = status;
    this.code = code;
    this.problem = problem;
    this.requestId = requestId;
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }

  static fromResponse(response: Response, body: unknown): ApiError {
    const requestId = response.headers.get("X-Request-Id");
    if (isProblemDetails(body)) {
      return new ApiError(
        body.detail ?? body.title,
        body.status,
        body.code,
        body,
        body.request_id ?? requestId,
      );
    }
    return new ApiError(
      `Request failed with status ${String(response.status)}`,
      response.status,
      response.status >= 500 ? "server_error" : "http_error",
      null,
      requestId,
    );
  }

  static network(cause: unknown): ApiError {
    return new ApiError("The PromptOS API could not be reached.", 0, "network_error", null, null, {
      cause,
    });
  }
}

export function isProblemDetails(value: unknown): value is ProblemDetails {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.status === "number" &&
    typeof candidate.title === "string" &&
    typeof candidate.code === "string" &&
    typeof candidate.type === "string"
  );
}
