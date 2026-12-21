export default function TipstersLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="h-[4.5rem] bg-[var(--card)] border-b border-[var(--separator)]" />
      <div className="section-ux-page-wide pb-24 w-full min-w-0">
        <div className="mb-5">
          <div className="h-3 w-24 rounded-full bg-[var(--fill-secondary)] animate-pulse mb-2" />
          <div className="h-7 w-44 rounded-lg bg-[var(--fill-secondary)] animate-pulse mb-1.5" />
          <div className="h-4 w-72 max-w-full rounded-full bg-[var(--fill-secondary)] animate-pulse opacity-70" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-4 animate-pulse"
              style={{ animationDelay: `${i * 45}ms` }}
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="h-12 w-12 rounded-full bg-[var(--fill-secondary)] shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-4 w-32 rounded bg-[var(--fill-secondary)]" />
                  <div className="h-3 w-24 rounded bg-[var(--fill-secondary)] opacity-70" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--separator)]">
                <div className="h-9 rounded-lg bg-[var(--fill-secondary)]" />
                <div className="h-9 rounded-lg bg-[var(--fill-secondary)]" />
                <div className="h-9 rounded-lg bg-[var(--fill-secondary)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
