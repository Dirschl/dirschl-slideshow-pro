type PublicAsset = {
  originalUrl: string;
  local4kUrl: string | null;
  webFhdUrl: string | null;
  thumb240Url?: string | null;
  coverUrl?: string | null;
  coverThumbUrl?: string | null;
  originalFilename?: string;
};

type PublicSlide = {
  id: string;
  posterUrl?: string | null;
  asset: PublicAsset | null;
};

type PublicTrack = {
  asset: PublicAsset;
};

type PublicShowLike = {
  slug: string;
  downloadsEnabled?: boolean;
  brandLogoUrl?: string | null;
  slides: PublicSlide[];
  tracks: PublicTrack[];
};

function stripQuery(url: string) {
  return url.split(/[?#]/, 1)[0];
}

export function collectShowAssetUrls(show: PublicShowLike) {
  const urls = new Set<string>();

  const add = (value: string | null | undefined) => {
    if (!value || !value.startsWith("/uploads/")) return;
    urls.add(stripQuery(value));
  };

  for (const slide of show.slides) {
    add(slide.posterUrl);
    if (!slide.asset) continue;
    add(slide.asset.originalUrl);
    add(slide.asset.local4kUrl);
    add(slide.asset.webFhdUrl);
    add(slide.asset.thumb240Url);
  }

  for (const track of show.tracks) {
    add(track.asset.originalUrl);
    add(track.asset.local4kUrl);
    add(track.asset.webFhdUrl);
    add(track.asset.coverUrl);
    add(track.asset.coverThumbUrl);
  }

  add(show.brandLogoUrl);

  return urls;
}

export function buildProtectedMediaUrl(
  slug: string,
  assetUrl: string | null | undefined,
  accessQuery?: string
) {
  if (!assetUrl || !assetUrl.startsWith("/")) return assetUrl || null;
  const params = new URLSearchParams();
  params.set("src", stripQuery(assetUrl));
  if (accessQuery) {
    const extra = new URLSearchParams(accessQuery.startsWith("?") ? accessQuery.slice(1) : accessQuery);
    const access = extra.get("access");
    const email = extra.get("email");
    if (access) params.set("access", access);
    if (email) params.set("email", email);
  }
  return `/api/public/slideshows/${encodeURIComponent(slug)}/media?${params.toString()}`;
}

function protectAsset(
  slug: string,
  asset: PublicAsset,
  accessQuery: string,
  allowOriginal: boolean
): PublicAsset {
  const playbackFallback =
    asset.local4kUrl || asset.webFhdUrl || asset.thumb240Url || asset.originalUrl;

  return {
    ...asset,
    originalUrl:
      buildProtectedMediaUrl(
        slug,
        allowOriginal ? asset.originalUrl : playbackFallback,
        accessQuery
      ) || asset.originalUrl,
    local4kUrl: asset.local4kUrl
      ? buildProtectedMediaUrl(slug, asset.local4kUrl, accessQuery)
      : null,
    webFhdUrl: asset.webFhdUrl
      ? buildProtectedMediaUrl(slug, asset.webFhdUrl, accessQuery)
      : null,
    thumb240Url: asset.thumb240Url
      ? buildProtectedMediaUrl(slug, asset.thumb240Url, accessQuery)
      : null,
    coverUrl: asset.coverUrl
      ? buildProtectedMediaUrl(slug, asset.coverUrl, accessQuery)
      : asset.coverUrl,
    coverThumbUrl: asset.coverThumbUrl
      ? buildProtectedMediaUrl(slug, asset.coverThumbUrl, accessQuery)
      : asset.coverThumbUrl
  };
}

/** Rewrite absolute /uploads URLs to the access-checked media proxy. */
export function protectShowMediaUrls<T extends PublicShowLike>(
  show: T,
  accessQuery = ""
): T {
  const allowOriginal = Boolean(show.downloadsEnabled);

  return {
    ...show,
    brandLogoUrl: show.brandLogoUrl
      ? buildProtectedMediaUrl(show.slug, show.brandLogoUrl, accessQuery)
      : show.brandLogoUrl,
    slides: show.slides.map((slide) => ({
      ...slide,
      posterUrl: slide.posterUrl ? buildProtectedMediaUrl(show.slug, slide.posterUrl, accessQuery) : slide.posterUrl,
      asset: slide.asset ? protectAsset(show.slug, slide.asset, accessQuery, allowOriginal) : null
    })),
    tracks: show.tracks.map((track) => ({
      ...track,
      asset: protectAsset(show.slug, track.asset, accessQuery, allowOriginal)
    }))
  };
}

export function resolveShowAssetPath(show: PublicShowLike, requestedSrc: string) {
  const normalized = stripQuery(requestedSrc);
  if (!normalized.startsWith("/uploads/")) return null;
  const allowed = collectShowAssetUrls(show);
  if (!allowed.has(normalized)) return null;
  return normalized;
}
