"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { t, type AppLocale } from "@/lib/i18n";

export function VideoPosterDialog({
  locale, videoUrl, posterUrl, youtube, onSave, onClose
}: {
  locale: AppLocale;
  videoUrl?: string | null;
  posterUrl?: string | null;
  youtube: boolean;
  onSave: (form: FormData) => Promise<void>;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(form: FormData) {
    setBusy(true);
    setError("");
    try {
      await onSave(form);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t(locale, "posterFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[85] grid place-items-center overflow-y-auto bg-black/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="video-poster-title"
        className="w-full max-w-2xl space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}
      >
        <h2 id="video-poster-title" className="font-semibold">{t(locale, "videoPoster")}</h2>
        {videoUrl && !youtube ? (
          <video ref={video} src={videoUrl} poster={posterUrl || undefined} controls playsInline preload="metadata"
            className="aspect-video max-h-[50vh] w-full rounded-md bg-black" />
        ) : posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={posterUrl} alt={t(locale, "videoPoster")} className={`aspect-video max-h-[50vh] w-full bg-black ${youtube ? "object-cover" : "object-contain"}`} />
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!youtube && (
            <Button type="button" disabled={busy || !videoUrl} onClick={() => {
              const player = video.current;
              if (!player || player.readyState < 1) {
                setError(t(locale, "posterVideoWait"));
                return;
              }
              player.pause();
              const form = new FormData();
              form.set("seconds", String(Math.min(player.currentTime, Math.max(0, player.duration - 0.1))));
              void save(form);
            }}>{t(locale, "posterUseFrame")}</Button>
          )}
          <Button type="button" variant="outline" disabled={busy} onClick={() => void save(new FormData())}>
            {t(locale, youtube ? "posterFromYouTube" : "posterAutomatic")}
          </Button>
          <label className="inline-flex cursor-pointer items-center rounded-md border border-slate-600 px-4 py-2 text-sm focus-within:ring-2 focus-within:ring-cyan-400">
            {t(locale, "posterPickImage")}
            <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={(event) => {
              const file = event.target.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              const form = new FormData();
              form.set("file", file);
              void save(form);
            }} />
          </label>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t(locale, "close")}</Button>
        </div>
        {busy && <p role="status" className="text-sm text-slate-300">{t(locale, "posterSaving")}</p>}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      </section>
    </div>
  );
}
