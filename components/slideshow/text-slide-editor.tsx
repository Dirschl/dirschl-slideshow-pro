"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createTextBlockId,
  ensureTextBlocks,
  normalizeTextBlock,
  presetTextBlocks,
  type TextBlock
} from "@/lib/text-blocks";

type Props = {
  title: string;
  initialText: string;
  initialLayout: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
  initialBlocks?: TextBlock[] | null;
  onClose: () => void;
  onSave: (payload: {
    textContent: string;
    textLayout: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
    textBlocks: TextBlock[];
  }) => Promise<void>;
  onDuplicate?: () => Promise<void>;
};

export function TextSlideEditor({
  title,
  initialText,
  initialLayout,
  initialBlocks,
  onClose,
  onSave,
  onDuplicate
}: Props) {
  const { t } = useLocale();
  const [blocks, setBlocks] = useState<TextBlock[]>(() =>
    ensureTextBlocks({
      textBlocks: initialBlocks,
      textContent: initialText,
      textLayout: initialLayout === "CUSTOM" ? "CENTER" : initialLayout
    })
  );
  const [selectedId, setSelectedId] = useState<string | null>(blocks[0]?.id || null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!selectedId && blocks[0]) setSelectedId(blocks[0].id);
  }, [blocks, selectedId]);

  const selected = blocks.find((block) => block.id === selectedId) || null;

  function applyPreset(preset: "CENTER" | "LOWER_THIRD" | "SPLIT") {
    const text = selected?.text || initialText || "Text";
    const next = presetTextBlocks(preset, text);
    setBlocks(next);
    setSelectedId(next[0]?.id || null);
  }

  function updateSelected(patch: Partial<TextBlock>) {
    if (!selected) return;
    setBlocks((current) =>
      current.map((block) =>
        block.id === selected.id ? normalizeTextBlock({ ...block, ...patch }) : block
      )
    );
  }

  function addBlock() {
    const next = normalizeTextBlock({
      id: createTextBlockId(),
      text: "Neuer Text",
      x: 0.2,
      y: 0.2,
      w: 0.6,
      h: 0.2
    });
    setBlocks((current) => [...current, next]);
    setSelectedId(next.id);
  }

  function removeSelected() {
    if (!selected || blocks.length <= 1) return;
    const next = blocks.filter((block) => block.id !== selected.id);
    setBlocks(next);
    setSelectedId(next[0]?.id || null);
  }

  function onPointerDown(event: React.PointerEvent, blockId: string) {
    event.preventDefault();
    event.stopPropagation();
    const block = blocks.find((item) => item.id === blockId);
    if (!block) return;
    setSelectedId(blockId);
    dragRef.current = {
      id: blockId,
      startX: event.clientX,
      startY: event.clientY,
      originX: block.x,
      originY: block.y
    };
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent) {
    const drag = dragRef.current;
    const frame = frameRef.current;
    if (!drag || !frame) return;
    const rect = frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (event.clientX - drag.startX) / rect.width;
    const dy = (event.clientY - drag.startY) / rect.height;
    setBlocks((current) =>
      current.map((block) =>
        block.id === drag.id
          ? normalizeTextBlock({
              ...block,
              x: drag.originX + dx,
              y: drag.originY + dy
            })
          : block
      )
    );
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const textContent = blocks.map((block) => block.text).filter(Boolean).join("\n\n") || initialText;
      await onSave({
        textContent,
        textLayout: "CUSTOM",
        textBlocks: blocks
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <form
        className="grid max-h-[94vh] w-full max-w-5xl gap-3 overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl lg:grid-cols-[1fr,280px]"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void handleSave(event)}
      >
        <div className="min-h-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">{title}</p>
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("CENTER")}>
                Zentriert
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("LOWER_THIRD")}>
                Unten
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("SPLIT")}>
                Split
              </Button>
            </div>
          </div>

          <div
            ref={frameRef}
            className="relative aspect-video w-full touch-none overflow-hidden rounded-xl border border-slate-700 bg-black"
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
          >
            {blocks.map((block) => (
              <div
                key={block.id}
                onPointerDown={(event) => onPointerDown(event, block.id)}
                className={`absolute cursor-move overflow-hidden rounded border px-2 py-1 ${
                  selectedId === block.id ? "border-cyan-400 bg-cyan-500/10" : "border-white/30 bg-black/20"
                }`}
                style={{
                  left: `${block.x * 100}%`,
                  top: `${block.y * 100}%`,
                  width: `${block.w * 100}%`,
                  height: `${block.h * 100}%`,
                  color: block.color,
                  fontSize: `${Math.max(12, block.fontSize * 0.35)}px`,
                  fontWeight: block.fontWeight,
                  textAlign: block.align,
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.25
                }}
              >
                {block.text || "Text"}
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400">{t("textBoxHelp")}</p>
        </div>

        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={addBlock}>
              {t("addTextBox")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={removeSelected} disabled={!selected || blocks.length <= 1}>
              {t("deleteBox")}
            </Button>
          </div>

          {selected ? (
            <div className="space-y-2 rounded border border-slate-800 p-2">
              <textarea
                value={selected.text}
                onChange={(event) => updateSelected({ text: event.target.value })}
                className="min-h-24 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                placeholder={t("textPlaceholder")}
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-400">
                  {t("alignment")}
                  <select
                    className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                    value={selected.align}
                    onChange={(event) =>
                      updateSelected({ align: event.target.value as TextBlock["align"] })
                    }
                  >
                    <option value="left">{t("alignLeft")}</option>
                    <option value="center">{t("alignCenter")}</option>
                    <option value="right">{t("alignRight")}</option>
                  </select>
                </label>
                <label className="text-xs text-slate-400">
                  {t("weight")}
                  <select
                    className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                    value={selected.fontWeight}
                    onChange={(event) =>
                      updateSelected({ fontWeight: event.target.value as TextBlock["fontWeight"] })
                    }
                  >
                    <option value="normal">{t("weightNormal")}</option>
                    <option value="bold">{t("weightBold")}</option>
                  </select>
                </label>
              </div>
              <label className="block text-xs text-slate-400">
                {t("fontSize")}
                <Input
                  type="number"
                  min={12}
                  max={120}
                  value={selected.fontSize}
                  onChange={(event) => updateSelected({ fontSize: Number(event.target.value) || 42 })}
                  className="mt-1 border-slate-700 bg-slate-950"
                />
              </label>
              <label className="block text-xs text-slate-400">
                {t("color")}
                <Input
                  type="color"
                  value={selected.color}
                  onChange={(event) => updateSelected({ color: event.target.value })}
                  className="mt-1 h-9 border-slate-700 bg-slate-950"
                />
              </label>
            </div>
          ) : (
            <p className="text-xs text-slate-500">{t("noTextBoxSelected")}</p>
          )}

          {message && <p className="text-xs text-slate-300">{message}</p>}

          <div className="mt-auto flex flex-wrap gap-2 pt-2">
            {onDuplicate && (
              <Button type="button" variant="outline" onClick={() => void onDuplicate()}>
                {t("duplicate")}
              </Button>
            )}
            <Button type="submit" disabled={saving}>
              {saving ? t("saving") : t("save")}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("close")}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
