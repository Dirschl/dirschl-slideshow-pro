"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";

type CropSettings = {
  x: number;
  y: number;
  zoom: number;
};

type Props = {
  imageUrl: string;
  title: string;
  initialCrop?: Partial<CropSettings>;
  onClose: () => void;
  onSave: (crop: CropSettings) => Promise<void>;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ImageCropDialog({ imageUrl, title, initialCrop, onClose, onSave }: Props) {
  const { t } = useLocale();
  const [crop, setCrop] = useState<CropSettings>({
    x: clamp(Number(initialCrop?.x ?? 0.5), 0, 1),
    y: clamp(Number(initialCrop?.y ?? 0.5), 0, 1),
    zoom: clamp(Number(initialCrop?.zoom ?? 1), 1, 4)
  });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    clientX: number;
    clientY: number;
    x: number;
    y: number;
    overflowX: number;
    overflowY: number;
  } | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    const update = () => {
      const rect = frame.getBoundingClientRect();
      setFrameSize({ width: rect.width, height: rect.height });
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => {
    if (!naturalSize.width || !naturalSize.height || !frameSize.width || !frameSize.height) {
      return null;
    }

    const baseScale = Math.max(
      frameSize.width / naturalSize.width,
      frameSize.height / naturalSize.height
    );
    const width = naturalSize.width * baseScale * crop.zoom;
    const height = naturalSize.height * baseScale * crop.zoom;
    const overflowX = Math.max(0, width - frameSize.width);
    const overflowY = Math.max(0, height - frameSize.height);

    return {
      width,
      height,
      overflowX,
      overflowY,
      left: -overflowX * crop.x,
      top: -overflowY * crop.y
    };
  }, [crop.x, crop.y, crop.zoom, frameSize.height, frameSize.width, naturalSize.height, naturalSize.width]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(crop);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Zuschnitt konnte nicht gespeichert werden.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4" onClick={onClose}>
      <section
        className="w-full max-w-5xl rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold text-slate-100">{t("cropSetupTitle")}</h2>
            <p className="mt-1 max-w-3xl text-xs text-slate-400">
              {title} · {t("cropHelp")}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>{t("close")}</Button>
        </div>

        <div
          ref={frameRef}
          className="relative aspect-video w-full touch-none overflow-hidden rounded-xl border-2 border-cyan-400 bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.25)] cursor-grab active:cursor-grabbing"
          onPointerDown={(event) => {
            if (!geometry) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = {
              clientX: event.clientX,
              clientY: event.clientY,
              x: crop.x,
              y: crop.y,
              overflowX: geometry.overflowX,
              overflowY: geometry.overflowY
            };
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag) return;
            const deltaX = event.clientX - drag.clientX;
            const deltaY = event.clientY - drag.clientY;
            setCrop((current) => ({
              ...current,
              x: drag.overflowX > 0 ? clamp(drag.x - deltaX / drag.overflowX, 0, 1) : 0.5,
              y: drag.overflowY > 0 ? clamp(drag.y - deltaY / drag.overflowY, 0, 1) : 0.5
            }));
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
        >
          <img
            src={imageUrl}
            alt={title}
            draggable={false}
            onLoad={(event) => {
              setNaturalSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight
              });
            }}
            className="pointer-events-none absolute max-w-none select-none"
            style={geometry ? {
              width: geometry.width,
              height: geometry.height,
              left: geometry.left,
              top: geometry.top
            } : { opacity: 0 }}
          />
          <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
            {Array.from({ length: 9 }).map((_, index) => (
              <div key={index} className="border border-white/40" />
            ))}
          </div>
          <div className="pointer-events-none absolute inset-3 rounded border border-white/55" />
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-[1fr,auto] md:items-end">
          <label className="grid gap-1 text-xs text-slate-300">
            Zoom · {crop.zoom.toFixed(2)}×
            <input
              type="range"
              min="1"
              max="4"
              step="0.01"
              value={crop.zoom}
              onChange={(event) => setCrop((current) => ({ ...current, zoom: Number(event.target.value) }))}
              className="w-full accent-cyan-400"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setCrop({ x: 0.5, y: 0.5, zoom: 1 })}
            >
              {t("centerCrop")}
            </Button>
            <Button type="button" disabled={saving || !naturalSize.width} onClick={() => void save()}>
              {saving ? t("cropSaving") : t("cropSave")}
            </Button>
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      </section>
    </div>
  );
}
