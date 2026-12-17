import { ApiError } from "@/services/api";

/** A short, specific message for a failed upload. */
export function describeUploadError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "file_type_not_allowed") {
      return "This type of file is not allowed in the vault.";
    }
    if (error.code === "payload_too_large") return error.message;
    if (error.code === "read_only_role") return "Viewers cannot upload files.";
    if (error.isNetworkError) return "The upload did not reach the server. Check your connection.";
    return error.message;
  }
  return "The file could not be uploaded.";
}
