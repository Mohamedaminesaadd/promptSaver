import { WorkspaceToggles } from "./VaultWorkspace";
import { VaultOverview } from "./VaultOverview";

/** The vault route with no note open: the vault's status, in the center pane. */
export function VaultHome() {
  return (
    <div className="@container h-full overflow-y-auto">
      <div className="flex items-center gap-2 px-(--space-page-x) pt-3">
        <WorkspaceToggles side="leading" />
      </div>
      <div className="mx-auto w-full max-w-(--layout-content-max) px-(--space-page-x) pt-2 pb-(--space-page-y)">
        <VaultOverview />
      </div>
    </div>
  );
}
