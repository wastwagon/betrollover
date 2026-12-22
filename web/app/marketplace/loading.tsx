import { PICK_CARDS_GRID } from '@/lib/pick-card-layout';

export default function MarketplaceLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="h-[4.5rem] bg-[var(--card)] border-b border-[var(--separator)]" />
      <div className="section-ux-page-wide pb-24 w-full min-w-0">
        <div className="mb-5">
          <div className="h-3 w-24 rounded-full bg-[var(--fill-secondary)] animate-pulse mb-2" />
          <div className="h-7 w-52 rounded-lg bg-[var(--fill-secondary)] animate-pulse mb-1.5" />
          <div className="h-4 w-72 max-w-full rounded-full bg-[var(--fill-secondary)] animate-pulse opacity-70" />
        </div>

        <div className="flex flex-wrap gap-2 mb-5">
          {[88, 72, 96, 80, 84].map((w, i) => (
            <div
              key={i}
              className="h-9 rounded-full bg-[var(--fill-secondary)] animate-pulse"
              style={{ width: w, animationDelay: `${i * 35}ms` }}
            />
          ))}
        </div>

        <div className={PICK_CARDS_GRID}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-4 animate-pulse"
              style={{ animationDelay: `${i * 45}ms` }}
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="h-10 w-10 rounded-full bg-[var(--fill-secondary)] shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-4 w-28 rounded bg-[var(--fill-secondary)]" />
                  <div className="h-3 w-20 rounded bg-[var(--fill-secondary)] opacity-70" />
                </div>
                <div className="h-6 w-14 rounded-full bg-[var(--fill-secondary)]" />
              </div>
              <div className="h-5 w-4/5 rounded bg-[var(--fill-secondary)] mb-2" />
              <div className="h-3.5 w-full rounded bg-[var(--fill-secondary)] opacity-60 mb-1.5" />
              <div className="h-3.5 w-2/3 rounded bg-[var(--fill-secondary)] opacity-50 mb-4" />
              <div className="flex items-center justify-between pt-3 border-t border-[var(--separator)]">
                <div className="h-4 w-16 rounded bg-[var(--fill-secondary)]" />
                <div className="h-9 w-24 rounded-xl bg-[var(--fill-secondary)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
