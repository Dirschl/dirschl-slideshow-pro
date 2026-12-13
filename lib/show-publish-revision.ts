import { createHash } from "node:crypto";
import type { getShowById } from "@/lib/slideshow-store";

type ShowSnapshot = NonNullable<Awaited<ReturnType<typeof getShowById>>>;

export function getShowPublishRevision(show: ShowSnapshot) {
  return createHash("sha256").update(JSON.stringify(show)).digest("hex");
}
