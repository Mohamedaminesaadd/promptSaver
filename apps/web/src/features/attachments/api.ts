import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";

import { vaultKeys } from "@/services/vault/queries";
import { vaultRepository } from "@/services/vault/vaultRepository";
import type { AttachmentUploadResponse } from "@/types/api";

export const attachmentsQuery = queryOptions({
  queryKey: vaultKeys.attachments(),
  queryFn: () => vaultRepository.listAttachments(),
});

/** `![[image.png]]` → `image.png`. */
export function embedTarget(embed: string): string {
  return embed.replace(/^!?\[\[/, "").replace(/\]\]$/, "");
}

/** Upload files one by one (the server checks type and size of each). */
export function useUploadAttachments() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (files: File[]): Promise<AttachmentUploadResponse[]> => {
      const results: AttachmentUploadResponse[] = [];
      for (const file of files) {
        results.push(await vaultRepository.uploadAttachment(file));
      }
      return results;
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[0] === "vault" &&
          (query.queryKey[1] === "attachments" || query.queryKey[1] === "info"),
      }),
  });
}
