import { protectShowMediaUrls } from "@/lib/public-media";

type AccessParams = {
  access?: string;
  email?: string;
};

export function buildAccessQuery(params: AccessParams) {
  const query = new URLSearchParams();
  if (params.access) query.set("access", params.access);
  if (params.email) query.set("email", params.email);
  return query.toString();
}

export function withProtectedPublicShow<T extends { slug: string; downloadsEnabled?: boolean; slides: any[]; tracks: any[] }>(
  show: T,
  params: AccessParams
) {
  return protectShowMediaUrls(show, buildAccessQuery(params));
}
