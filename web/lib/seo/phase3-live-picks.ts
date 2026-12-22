import { couponDisplayHeading, type PublicCouponMeta } from '@/lib/seo/public-content';
import { backendFetch, getServerBackendOrigin } from '@/lib/seo/server-backend';

export type Phase3LiveItem = {
  href: string;
  title: string;
  meta?: string;
};

function asItems(data: unknown): PublicCouponMeta[] {
  const raw = data as { items?: unknown } | unknown[];
  const items = Array.isArray(raw) ? raw : Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  return items as PublicCouponMeta[];
}

function toLiveItems(items: PublicCouponMeta[], limit: number): Phase3LiveItem[] {
  const out: Phase3LiveItem[] = [];
  for (const item of items) {
    const id = Number(item.id);
    if (!Number.isFinite(id)) continue;
    const tipster = item.tipster?.displayName || item.tipster?.username;
    const result = (item.result || '').toString().toLowerCase();
    out.push({
      href: `/coupons/${id}`,
      title: couponDisplayHeading(item),
      meta: [result || null, tipster || null].filter(Boolean).join(' · ') || undefined,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchJson(path: string): Promise<unknown | null> {
  const res = await backendFetch(`${getServerBackendOrigin()}${path}`, {
    next: { revalidate: 120 },
  });
  if (!res || !res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Best-effort live lists for Phase 3 hubs. Falls back across endpoints. */
export async function fetchPhase3LivePicks(
  kind: 'today' | 'settled' | 'btts' | 'over25' | 'ghana' | undefined,
  limit = 8,
): Promise<Phase3LiveItem[]> {
  if (!kind) return [];

  if (kind === 'settled') {
    const data = await fetchJson(`/api/v1/accumulators/archive?limit=${limit}`);
    return data ? toLiveItems(asItems(data), limit) : [];
  }


  // today / market hubs: marketplace football slice
  const data = await fetchJson(`/api/v1/accumulators/marketplace/public?limit=${limit}&sport=football`);
  if (data) return toLiveItems(asItems(data), limit);

  const archive = await fetchJson(`/api/v1/accumulators/archive?limit=${limit}`);
  return archive ? toLiveItems(asItems(archive), limit) : [];
}
