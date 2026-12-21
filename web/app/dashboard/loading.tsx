export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="h-[4.5rem] bg-[var(--card)] border-b border-[var(--separator)]" />
      <div className="section-ux-dashboard-shell-spacious pb-24 w-full min-w-0">
        <div className="mb-6">
          <div className="h-3 w-24 rounded-full bg-[var(--fill-secondary)] animate-pulse mb-2" />
          <div className="h-7 w-52 rounded-lg bg-[var(--fill-secondary)] animate-pulse mb-1.5" />
          <div className="h-4 w-64 max-w-full rounded-full bg-[var(--fill-secondary)] animate-pulse opacity-70" />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="h-10 w-56 rounded-xl bg-[var(--fill-secondary)] animate-pulse" />
          <div className="h-10 w-44 rounded-full bg-[var(--card)] border border-[var(--separator)] animate-pulse" />
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-4 animate-pulse"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="h-3 w-20 rounded bg-[var(--fill-secondary)] mb-2" />
              <div className="h-6 w-24 rounded bg-[var(--fill-secondary)]" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-4 flex items-center gap-3 animate-pulse"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="h-10 w-10 rounded-xl bg-[var(--fill-secondary)] shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="h-4 w-32 rounded bg-[var(--fill-secondary)]" />
                <div className="h-3 w-44 max-w-full rounded bg-[var(--fill-secondary)] opacity-70" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
