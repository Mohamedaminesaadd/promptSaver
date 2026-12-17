import { splitWikilink } from "@/lib/markdown/syntax";
import type { AttachmentInfo, OutgoingLink } from "@/types/api";

export type AttachmentResolver = (target: string) => string | null;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Maps embed targets (`![[image.png]]`, `![alt](assets/chart.png)`) to attachment URLs:
 * first the links the server resolved for this note, then files uploaded in this editing
 * session, then a unique filename match among the vault's attachments.
 */
export function createAttachmentResolver(
  links: readonly OutgoingLink[],
  uploaded: ReadonlyMap<string, string>,
  attachments: readonly AttachmentInfo[],
  urlFor: (id: string) => string,
): AttachmentResolver {
  const byTarget = new Map<string, string>();
  for (const link of links) {
    if (!link.target_attachment_id) continue;
    if (link.kind === "markdown") {
      byTarget.set(link.target_raw, link.target_attachment_id);
      byTarget.set(decode(link.target_raw), link.target_attachment_id);
    } else {
      byTarget.set(splitWikilink(link.target_raw).target, link.target_attachment_id);
    }
  }
  for (const [target, id] of uploaded) byTarget.set(target, id);

  const byPath = new Map<string, string>();
  const byName = new Map<string, string | null>();
  for (const attachment of attachments) {
    byPath.set(attachment.path.toLowerCase(), attachment.id);
    const name = (attachment.path.split("/").at(-1) ?? attachment.path).toLowerCase();
    byName.set(name, byName.has(name) ? null : attachment.id);
  }

  return (target) => {
    const known = byTarget.get(target);
    if (known) return urlFor(known);
    const key = target.toLowerCase().replace(/^\/+/, "");
    const id = byPath.get(key) ?? (key.includes("/") ? undefined : byName.get(key));
    return id ? urlFor(id) : null;
  };
}

/** The shortest embed text for an existing attachment: its name when unique, else its path. */
export function embedFor(attachment: AttachmentInfo, all: readonly AttachmentInfo[]): string {
  const name = attachment.path.split("/").at(-1) ?? attachment.path;
  const clashes = all.filter(
    (other) =>
      other.id !== attachment.id &&
      (other.path.split("/").at(-1) ?? other.path).toLowerCase() === name.toLowerCase(),
  );
  return `![[${clashes.length > 0 ? attachment.path : name}]]`;
}
