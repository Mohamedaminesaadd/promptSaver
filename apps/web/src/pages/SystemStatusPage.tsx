import { SystemStatus } from "@/features/system";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

export function SystemStatusPage() {
  useDocumentTitle("System status");
  return <SystemStatus />;
}
