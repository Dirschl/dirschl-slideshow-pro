"use client";

export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="de">
      <body className="bg-slate-950 text-slate-100">
        <main className="flex min-h-screen items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <h1 className="text-lg font-semibold">Kritischer Fehler</h1>
            <p className="mt-2 text-sm text-slate-300">
              {error.message || "Unbekannter Fehler"}
            </p>
            <button
              type="button"
              className="mt-4 rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800"
              onClick={() => reset()}
            >
              Neu laden
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
