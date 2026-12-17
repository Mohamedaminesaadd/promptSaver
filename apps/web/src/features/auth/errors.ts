import { ApiError } from "@/services/api";

export interface FormProblem {
  title: string;
  description: string;
}

/** Turn a failed sign-in or setup into words for the form. Never shows a stack trace. */
export function describeAuthError(error: unknown): FormProblem {
  if (!(error instanceof ApiError)) {
    return { title: "Something went wrong", description: "Please try again." };
  }
  if (error.isNetworkError) {
    return {
      title: "Cannot reach PromptOS",
      description: "Check that the API is running and your connection works, then try again.",
    };
  }
  switch (error.code) {
    case "invalid_credentials":
      return {
        title: "Sign-in failed",
        description: "The email or password is incorrect.",
      };
    case "rate_limited":
      return {
        title: "Too many attempts",
        description: "Wait a minute before trying again.",
      };
    case "setup_already_done":
      return {
        title: "PromptOS is already set up",
        description: "An owner account exists. Sign in instead.",
      };
    case "csrf_failed":
      return {
        title: "This page cannot sign you in",
        description:
          "The request came from an address PromptOS does not trust. Open PromptOS at its configured address.",
      };
    case "validation_error": {
      const first = error.problem?.errors?.[0]?.message;
      return { title: "Check the form", description: first ?? error.message };
    }
    default:
      return {
        title: error.status >= 500 ? "PromptOS had a problem" : "Request refused",
        description: error.message,
      };
  }
}
