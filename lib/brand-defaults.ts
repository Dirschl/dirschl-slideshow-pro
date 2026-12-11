/** Default branding for overview / gallery / OG when a show has no custom brand. */
export const DEFAULT_BRAND_LOGO_URL = "/brand/slideshow-pro-logo.png";
export const DEFAULT_OG_IMAGE_URL = "/brand/slideshow-pro-og.jpg";
/** Absolute OG image for social crawlers / published shows. */
export const DEFAULT_OG_IMAGE_ABSOLUTE_URL =
  "https://www.dirschl.com/wp-content/uploads/slideshow-pro-og-1200x630.jpg";
export const DEFAULT_BRAND_LINK_URL = "https://www.dirschl.com/app/slideshow-pro/";

export const DEFAULT_BRAND_HTML_EN =
  "Show presented by <strong>DIRSCHL Slideshow Pro &amp; App</strong>";
export const DEFAULT_BRAND_HTML_DE =
  "Show präsentiert von <strong>DIRSCHL Slideshow Pro &amp; App</strong>";

export function defaultBrandHtml(locale: "en" | "de" = "en") {
  return locale === "de" ? DEFAULT_BRAND_HTML_DE : DEFAULT_BRAND_HTML_EN;
}

export function withBrandDefaults<
  T extends {
    brandLogoUrl?: string | null;
    brandHtml?: string | null;
    brandLinkUrl?: string | null;
    ogImageUrl?: string | null;
  }
>(show: T, locale: "en" | "de" = "en"): T {
  return {
    ...show,
    brandLogoUrl: show.brandLogoUrl?.trim() ? show.brandLogoUrl : DEFAULT_BRAND_LOGO_URL,
    brandHtml: show.brandHtml?.trim() ? show.brandHtml : defaultBrandHtml(locale),
    brandLinkUrl: show.brandLinkUrl?.trim() ? show.brandLinkUrl : DEFAULT_BRAND_LINK_URL,
    ogImageUrl: show.ogImageUrl?.trim() ? show.ogImageUrl : DEFAULT_OG_IMAGE_URL
  };
}
