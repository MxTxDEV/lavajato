export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="space-y-3 py-4">
      <span className="sr-only">Carregando…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
      ))}
    </div>
  );
}
