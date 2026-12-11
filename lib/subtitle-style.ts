type SubtitleCssMap = Record<string, string>;

export type SubtitleRenderStyle = {
  hidden: boolean;
  fontColor: string;
  backgroundColor: string | null;
  fontSizePx: number;
  textAlign: "left" | "center" | "right";
  paddingX: number;
  paddingY: number;
  bottomPx: number;
  topPx?: number;
  left?: string;
  right?: string;
  width?: string;
  opacity: number;
  fontWeight?: string;
  fontFamily?: string;
  borderRadiusPx?: number;
  maxWidth?: string;
};

export const SUBTITLE_PRESETS = [
  {
    id: "compact",
    name: "DIRSCHL Small Center Bottom",
    css: `.sp-subtitle {
  max-width: 90%;
  bottom: 8px;
  padding: 12px 24px;
  background-color: rgba(0, 0, 0, 0.65);
  color: #ffffff;
  font-family: Arial, sans-serif;
  font-size: 56px;
  font-weight: 600;
  border-radius: 24px;
  text-align: center;
}`
  },
  {
    id: "left",
    name: "DIRSCHL Left Bottom Arial",
    css: `.sp-subtitle {
  left: 15px;
  max-width: 80%;
  bottom: 15px;
  padding: 18px 30px;
  background-color: rgba(0, 0, 0, 0.5);
  color: rgba(255, 255, 255, 0.9);
  font-family: Arial, serif;
  font-size: 60px;
  border-radius: 0;
  text-align: left;
}`
  },
  {
    id: "top",
    name: "DIRSCHL Right Top Corner",
    css: `.sp-subtitle {
  max-width: 90%;
  top: 0px;
  left: 0px;
  padding: 18px 30px;
  background-color: rgba(0, 0, 0, 0.5);
  color: rgba(255, 255, 255, 0.7);
  font-family: Georgia, serif;
  font-size: 60px;
  border-radius: 0;
  text-align: left;
}`
  }
] as const;

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  gray: "#808080",
  grey: "#808080",
  transparent: "transparent"
};

function stripImportant(value: string) {
  return value.replace(/\s*!important\s*$/i, "").trim();
}

function parseCssDeclarations(cssText?: string | null): SubtitleCssMap {
  const out: SubtitleCssMap = {};
  const value = (cssText || "").replace(/\/\*[\s\S]*?\*\//g, "").trim();
  if (!value) return out;
  const declarations = value.match(/^\.sp-subtitle\s*\{([^{}]*)\}\s*$/)?.[1] ?? value;
  for (const part of declarations.split(";")) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const raw = part.slice(idx + 1).trim();
    if (!key || !raw) continue;
    out[key] = stripImportant(raw);
  }
  return out;
}

function parsePx(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  const pxMatch = normalized.match(/^(-?\d+(?:\.\d+)?)px$/);
  if (pxMatch) return Number(pxMatch[1]);
  const unitless = normalized.match(/^(-?\d+(?:\.\d+)?)$/);
  if (unitless) return Number(unitless[1]);
  const remMatch = normalized.match(/^(-?\d+(?:\.\d+)?)rem$/);
  if (remMatch) return Number(remMatch[1]) * 16;
  const emMatch = normalized.match(/^(-?\d+(?:\.\d+)?)em$/);
  if (emMatch) return Number(emMatch[1]) * 16;
  return fallback;
}

function parseSideOffset(value: string | undefined) {
  const offset = value?.trim().toLowerCase();
  if (offset === "0") return "0px";
  return offset && /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|%|rem|em)$/.test(offset)
    ? offset
    : undefined;
}

function parseOpacity(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(1, parsed));
}

function normalizeCssColor(value: string | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized in NAMED_COLORS) return NAMED_COLORS[normalized];
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(normalized)) return normalized;
  const rgb = normalized.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    return normalized;
  }
  return null;
}

function colorToHexAndAlpha(input: string | null, fallbackHex: string) {
  if (!input || input === "transparent") return { hex: fallbackHex, alpha: 0 };
  const value = input.toLowerCase().trim();

  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const r = value[1];
    const g = value[2];
    const b = value[3];
    return { hex: `${r}${r}${g}${g}${b}${b}`.toUpperCase(), alpha: 1 };
  }
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return { hex: value.slice(1).toUpperCase(), alpha: 1 };
  }
  if (/^#[0-9a-f]{8}$/i.test(value)) {
    return {
      hex: value.slice(1, 7).toUpperCase(),
      alpha: Math.max(0, Math.min(1, Number.parseInt(value.slice(7), 16) / 255))
    };
  }
  const rgb = value.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const parts = rgb[1].split(",").map((item) => item.trim());
    const r = Math.max(0, Math.min(255, Number(parts[0]) || 0));
    const g = Math.max(0, Math.min(255, Number(parts[1]) || 0));
    const b = Math.max(0, Math.min(255, Number(parts[2]) || 0));
    const a = parts[3] !== undefined ? Math.max(0, Math.min(1, Number(parts[3]) || 0)) : 1;
    const hex = [r, g, b]
      .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    return { hex, alpha: a };
  }
  return { hex: fallbackHex, alpha: 1 };
}

export function resolveSubtitleRenderStyle(input: {
  subtitleCss?: string | null;
  subtitleBgColor?: string | null;
}) {
  const map = parseCssDeclarations(input.subtitleCss);
  const display = (map["display"] || "").toLowerCase();
  const visibility = (map["visibility"] || "").toLowerCase();
  const opacity = parseOpacity(map["opacity"], 1);
  const hidden =
    display === "none" ||
    visibility === "hidden" ||
    visibility === "collapse" ||
    opacity <= 0;

  const fallbackBg = normalizeCssColor(input.subtitleBgColor || "") || "#000000";
  const cssBg = normalizeCssColor(map["background-color"]) || fallbackBg;
  const cssColor = normalizeCssColor(map["color"]) || "#ffffff";
  const textAlign = (map["text-align"] || "").toLowerCase();
  const [paddingY, paddingX = paddingY] = map.padding?.split(/\s+/) ?? [];
  const top = parsePx(map.top, NaN);

  return {
    hidden,
    fontColor: cssColor,
    backgroundColor: cssBg === "transparent" ? null : cssBg,
    fontSizePx: Math.max(10, parsePx(map["font-size"], 52)),
    textAlign: textAlign === "left" || textAlign === "right" ? textAlign : ("center" as const),
    paddingX: Math.max(0, parsePx(map["padding-left"] || paddingX, 24)),
    paddingY: Math.max(0, parsePx(map["padding-top"] || paddingY, 12)),
    bottomPx: Math.max(0, parsePx(map["bottom"], 32)),
    topPx: Number.isFinite(top) ? Math.max(0, top) : undefined,
    width: map.width,
    left: parseSideOffset(map.left),
    right: parseSideOffset(map.right),
    opacity,
    fontWeight: map["font-weight"] || undefined,
    fontFamily: map["font-family"] || undefined,
    borderRadiusPx: Math.max(0, parsePx(map["border-radius"], 4)),
    maxWidth: map["max-width"] || undefined
  } satisfies SubtitleRenderStyle;
}

export function subtitleStyleToReactStyle(
  style: SubtitleRenderStyle
): Record<string, string | number> {
  const hasSideOffset = style.left !== undefined || style.right !== undefined;
  const inferredLeft = !hasSideOffset && style.textAlign === "left";
  const inferredRight = !hasSideOffset && style.textAlign === "right";
  const centered = !hasSideOffset && style.textAlign === "center";
  const output: Record<string, string | number> = {
    left: style.left ?? (centered ? "50%" : inferredLeft ? "20px" : "auto"),
    right: style.left === undefined ? style.right ?? (inferredRight ? "20px" : "auto") : "auto",
    transform: centered ? "translateX(-50%)" : "none",
    bottom: style.topPx === undefined ? `${style.bottomPx}px` : "auto",
    top: style.topPx === undefined ? "auto" : `${style.topPx}px`,
    color: style.fontColor,
    fontSize: `clamp(10px, ${style.fontSizePx / 38.4}cqw, ${style.fontSizePx}px)`,
    boxSizing: "border-box",
    width: style.width || "max-content",
    maxWidth: style.maxWidth || (inferredLeft || inferredRight ? "calc(100% - 40px)" : "calc(100% - 16px)"),
    overflowWrap: "anywhere",
    padding: `${Math.max(1, style.paddingY / 3)}px ${Math.max(1, style.paddingX / 3)}px`,
    opacity: style.opacity,
    textAlign: style.textAlign
  };

  output.backgroundColor = style.backgroundColor || "transparent";
  if (style.fontWeight) output.fontWeight = style.fontWeight;
  if (style.fontFamily) output.fontFamily = style.fontFamily;
  if (style.borderRadiusPx !== undefined) output.borderRadius = `${Math.max(0, style.borderRadiusPx / 3)}px`;

  return output;
}

export function subtitleStyleToFfmpeg(style: SubtitleRenderStyle) {
  const font = colorToHexAndAlpha(style.fontColor, "FFFFFF");
  const bg = colorToHexAndAlpha(style.backgroundColor, "000000");
  const color = `0x${font.hex}@${font.alpha * style.opacity}`;
  const boxColor =
    style.backgroundColor && bg.alpha > 0 ? `0x${bg.hex}@${Math.max(0, Math.min(1, bg.alpha * style.opacity))}` : null;

  return {
    fontColor: color,
    boxColor,
    fontSize: Math.max(10, Math.round(style.fontSizePx)),
    paddingX: Math.max(0, Math.round(style.paddingX)),
    paddingY: Math.max(0, Math.round(style.paddingY)),
    bottom: Math.max(0, Math.round(style.bottomPx)),
    top: style.topPx === undefined ? undefined : Math.round(style.topPx),
    widthFraction: style.width && /^\d+(?:\.\d+)?%$/.test(style.width)
      ? Math.min(1, Math.max(0.1, parseFloat(style.width) / 100)) : 1,
    textAlign: style.textAlign
  };
}
