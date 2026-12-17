import { useParams } from "react-router";

import { PromptDetailView } from "@/features/prompts";

export function PromptPage() {
  const { noteId = "" } = useParams();
  return <PromptDetailView noteId={noteId} />;
}
