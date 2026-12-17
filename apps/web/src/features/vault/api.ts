import { queryOptions } from "@tanstack/react-query";

import { apiClient, unwrap, type ApiClient } from "@/services/api";
import { vaultKeys } from "@/services/vault/queries";
import type { JobAccepted, TreeNode, VaultInfo } from "@/types/api";

export { vaultKeys };

/** While a reindex is queued or running, the overview refreshes this often. */
export const REINDEX_POLL_MS = 2_000;

export async function fetchVault(client: ApiClient = apiClient): Promise<VaultInfo> {
  return unwrap(client.GET("/api/v1/vault"));
}

export async function fetchVaultTree(
  path = "",
  depth = 1,
  client: ApiClient = apiClient,
): Promise<TreeNode> {
  return unwrap(
    client.GET("/api/v1/vault/tree", { params: { query: { path: path || null, depth } } }),
  );
}

/** Owner only: rebuild every index from the files on disk, in the worker. */
export async function startReindex(client: ApiClient = apiClient): Promise<JobAccepted> {
  return unwrap(client.POST("/api/v1/admin/reindex"));
}

export const vaultInfoQuery = queryOptions({
  queryKey: vaultKeys.info(),
  queryFn: () => fetchVault(),
  refetchInterval: (query) => {
    const state = query.state.data?.index.reindex;
    return state === "queued" || state === "running" ? REINDEX_POLL_MS : false;
  },
});

export function vaultTreeQuery(path = "", depth = 1) {
  return queryOptions({
    queryKey: vaultKeys.tree(path, depth),
    queryFn: () => fetchVaultTree(path, depth),
  });
}
