export default function WalletLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="h-[4.5rem] bg-[var(--card)] border-b border-[var(--separator)]" />
      <div className="section-ux-dashboard-shell pb-24 w-full min-w-0 space-y-4">
        <div className="mb-2">
          <div className="h-3 w-20 rounded-full bg-[var(--fill-secondary)] animate-pulse mb-2" />
          <div className="h-7 w-36 rounded-lg bg-[var(--fill-secondary)] animate-pulse mb-1.5" />
          <div className="h-4 w-64 max-w-full rounded-full bg-[var(--fill-secondary)] animate-pulse opacity-70" />
        </div>

        <div className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-5 space-y-3 animate-pulse">
          <div className="h-3 w-24 rounded bg-[var(--fill-secondary)]" />
          <div className="h-8 w-40 rounded-lg bg-[var(--fill-secondary)]" />
          <div className="h-10 w-56 rounded-xl bg-[var(--fill-secondary)]" />
          <div className="h-4 w-full rounded bg-[var(--fill-secondary)] opacity-60" />
        </div>

        <div className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--separator)] last:border-0 animate-pulse"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="h-4 w-44 rounded bg-[var(--fill-secondary)]" />
                <div className="h-3 w-28 rounded bg-[var(--fill-secondary)] opacity-70" />
              </div>
              <div className="h-4 w-20 rounded bg-[var(--fill-secondary)] shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
