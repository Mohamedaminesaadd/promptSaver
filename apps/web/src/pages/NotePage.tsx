import { useParams } from "react-router";

import { NoteScreen } from "@/features/vault";

export function NotePage() {
  const { noteId = "" } = useParams();
  return <NoteScreen noteId={noteId} />;
}
