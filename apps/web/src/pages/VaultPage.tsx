import { VaultWorkspace } from "@/features/vault";

/** `/vault/*`: the explorer, note and inspector panes; child routes fill the center. */
export function VaultPage() {
  return <VaultWorkspace />;
}
