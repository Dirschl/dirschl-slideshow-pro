import { useRef, type PointerEvent } from "react";

type Props = {
  logo: string;
  background?: string | null;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  onMove: (x: number, y: number) => void;
};

function normalized(value: number) {
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

export function WatermarkPositionPreview({ logo, background, x, y, scale, opacity, onMove }: Props) {
  const drag = useRef<{ id: number; offsetX: number; offsetY: number } | null>(null);

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onMove(
      normalized((event.clientX - rect.left) / rect.width - active.offsetX),
      normalized((event.clientY - rect.top) / rect.height - active.offsetY)
    );
  }

  return (
    <div
      className="relative aspect-video w-full max-w-2xl touch-none cursor-crosshair overflow-hidden rounded border border-slate-700 bg-black"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const onLogo = event.target instanceof Element && Boolean(event.target.closest("[data-watermark]"));
        drag.current = {
          id: event.pointerId,
          offsetX: onLogo ? (event.clientX - rect.left) / rect.width - x : 0,
          offsetY: onLogo ? (event.clientY - rect.top) / rect.height - y : 0
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        move(event);
      }}
      onPointerMove={move}
      onLostPointerCapture={(event) => {
        if (drag.current?.id === event.pointerId) drag.current = null;
      }}
    >
      {background && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={background} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
      )}
      <div
        data-watermark
        className="absolute max-w-[40%] -translate-x-1/2 -translate-y-1/2 cursor-grab outline outline-1 outline-cyan-300 active:cursor-grabbing"
        style={{ left: normalized(x) * 100 + "%", top: normalized(y) * 100 + "%", width: Math.min(0.6, Math.max(0.05, scale)) * 100 + "%" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt="" draggable={false} className="block h-auto w-full select-none" style={{ opacity }} />
      </div>
    </div>
  );
}
