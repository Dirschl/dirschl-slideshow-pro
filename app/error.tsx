"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h1 className="text-lg font-semibold">Ein Fehler ist aufgetreten</h1>
        <p className="mt-2 text-sm text-slate-300">
          Die Seite konnte nicht geladen werden.
        </p>
        <button
          type="button"
          className="mt-4 rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800"
          onClick={() => reset()}
        >
          Erneut versuchen
        </button>
      </div>
    </main>
  );
}
