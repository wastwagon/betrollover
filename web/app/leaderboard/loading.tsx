export default function LeaderboardLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="h-[4.5rem] bg-[var(--card)] border-b border-[var(--separator)]" />
      <div className="section-ux-page-wide pb-24 w-full min-w-0">
        <div className="mb-5">
          <div className="h-3 w-24 rounded-full bg-[var(--fill-secondary)] animate-pulse mb-2" />
          <div className="h-7 w-48 rounded-lg bg-[var(--fill-secondary)] animate-pulse mb-1.5" />
          <div className="h-4 w-80 max-w-full rounded-full bg-[var(--fill-secondary)] animate-pulse opacity-70" />
        </div>

        <div className="flex flex-wrap gap-2 mb-5">
          {[96, 84, 92, 78].map((w, i) => (
            <div
              key={i}
              className="h-9 rounded-full bg-[var(--fill-secondary)] animate-pulse"
              style={{ width: w, animationDelay: `${i * 35}ms` }}
            />
          ))}
        </div>

        <div className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] overflow-hidden">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--separator)] last:border-0 animate-pulse"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="h-6 w-6 rounded-full bg-[var(--fill-secondary)] shrink-0" />
                <div className="h-9 w-9 rounded-full bg-[var(--fill-secondary)] shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-4 w-32 rounded bg-[var(--fill-secondary)]" />
                  <div className="h-3 w-20 rounded bg-[var(--fill-secondary)] opacity-70" />
                </div>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <div className="h-4 w-14 rounded bg-[var(--fill-secondary)]" />
                <div className="h-4 w-16 rounded bg-[var(--fill-secondary)] hidden sm:block" />
                <div className="h-7 w-16 rounded-lg bg-[var(--fill-secondary)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
