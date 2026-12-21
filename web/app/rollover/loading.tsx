export default function RolloverLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="h-[4.5rem] bg-[var(--card)] border-b border-[var(--separator)]" />
      <div className="section-ux-page pb-24 w-full min-w-0">
        <div className="mb-6">
          <div className="h-3 w-28 rounded-full bg-[var(--fill-secondary)] animate-pulse mb-2" />
          <div className="h-7 w-56 rounded-lg bg-[var(--fill-secondary)] animate-pulse mb-1.5" />
          <div className="h-4 w-72 max-w-full rounded-full bg-[var(--fill-secondary)] animate-pulse opacity-70" />
        </div>

        <div className="grid grid-cols-7 gap-2 mb-6">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="h-16 rounded-xl bg-[var(--card)] border border-[var(--separator)] animate-pulse"
              style={{ animationDelay: `${i * 35}ms` }}
            />
          ))}
        </div>

        <div className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-5 space-y-4 animate-pulse">
          <div className="flex items-center justify-between gap-3">
            <div className="h-5 w-40 rounded bg-[var(--fill-secondary)]" />
            <div className="h-6 w-20 rounded-full bg-[var(--fill-secondary)]" />
          </div>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-xl bg-[var(--bg)] border border-[var(--separator)] p-3.5 space-y-2">
              <div className="h-4 w-3/4 rounded bg-[var(--fill-secondary)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--fill-secondary)] opacity-70" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
