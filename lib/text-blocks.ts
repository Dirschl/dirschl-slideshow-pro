export type TextBlock = {
  id: string;
  text: string;
  /** 0–1 relative to 16:9 frame */
  x: number;
  y: number;
  w: number;
  h: number;
  align: "left" | "center" | "right";
  fontSize: number;
  color: string;
  fontWeight: "normal" | "bold";
};

function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function createTextBlockId() {
  return `tb_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeTextBlock(input: Partial<TextBlock> & { text?: string }): TextBlock {
  const align = input.align === "left" || input.align === "right" ? input.align : "center";
  return {
    id: input.id || createTextBlockId(),
    text: typeof input.text === "string" ? input.text : "",
    x: clamp01(Number(input.x ?? 0.1)),
    y: clamp01(Number(input.y ?? 0.35)),
    w: Math.min(1, Math.max(0.05, Number(input.w ?? 0.8))),
    h: Math.min(1, Math.max(0.05, Number(input.h ?? 0.3))),
    align,
    fontSize: Math.min(120, Math.max(12, Number(input.fontSize ?? 42))),
    color: typeof input.color === "string" && input.color.trim() ? input.color.trim() : "#ffffff",
    fontWeight: input.fontWeight === "bold" ? "bold" : "normal"
  };
}

export function parseTextBlocks(raw: string | null | undefined): TextBlock[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map((item) => normalizeTextBlock(item as Partial<TextBlock>));
  } catch {
    return [];
  }
}

export function serializeTextBlocks(blocks: TextBlock[]) {
  return JSON.stringify(blocks.map((block) => normalizeTextBlock(block)));
}

export function presetTextBlocks(
  preset: "CENTER" | "LOWER_THIRD" | "SPLIT",
  text: string
): TextBlock[] {
  const content = text || "Text";
  if (preset === "LOWER_THIRD") {
    return [
      normalizeTextBlock({
        text: content,
        x: 0.08,
        y: 0.72,
        w: 0.84,
        h: 0.18,
        align: "left",
        fontSize: 36,
        fontWeight: "bold"
      })
    ];
  }
  if (preset === "SPLIT") {
    return [
      normalizeTextBlock({
        text: content,
        x: 0.05,
        y: 0.2,
        w: 0.4,
        h: 0.6,
        align: "center",
        fontSize: 34
      }),
      normalizeTextBlock({
        text: "",
        x: 0.55,
        y: 0.2,
        w: 0.4,
        h: 0.6,
        align: "center",
        fontSize: 34
      })
    ];
  }
  return [
    normalizeTextBlock({
      text: content,
      x: 0.1,
      y: 0.3,
      w: 0.8,
      h: 0.4,
      align: "center",
      fontSize: 48,
      fontWeight: "bold"
    })
  ];
}

/** Ensure editable blocks exist for legacy text slides. */
export function ensureTextBlocks(input: {
  textBlocks?: TextBlock[] | null;
  textContent?: string | null;
  textLayout?: string | null;
}) {
  if (input.textBlocks?.length) return input.textBlocks.map((block) => normalizeTextBlock(block));
  const layout =
    input.textLayout === "LOWER_THIRD" || input.textLayout === "SPLIT" ? input.textLayout : "CENTER";
  return presetTextBlocks(layout, input.textContent || "");
}

export function renderTextBlocksHtml(blocks: TextBlock[]) {
  const items = blocks
    .map((block) => {
      const style = [
        `position:absolute`,
        `left:${(block.x * 100).toFixed(2)}%`,
        `top:${(block.y * 100).toFixed(2)}%`,
        `width:${(block.w * 100).toFixed(2)}%`,
        `height:${(block.h * 100).toFixed(2)}%`,
        `display:flex`,
        `align-items:center`,
        `justify-content:${block.align === "left" ? "flex-start" : block.align === "right" ? "flex-end" : "center"}`,
        `text-align:${block.align}`,
        `color:${block.color}`,
        `font-size:clamp(14px, ${Math.max(1.2, block.fontSize / 24)}vw, ${block.fontSize}px)`,
        `font-weight:${block.fontWeight}`,
        `white-space:pre-wrap`,
        `overflow:hidden`,
        `padding:0.4em`,
        `box-sizing:border-box`,
        `line-height:1.25`
      ].join(";");
      const safe = block.text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      return `<div data-block="${block.id}" style="${style}">${safe}</div>`;
    })
    .join("");
  return `<div class="sp-text-canvas" style="position:relative;width:100%;height:100%;background:#000;color:#fff;">${items}</div>`;
}
