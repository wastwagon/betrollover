import { getApiUrl } from '@/lib/site-config';

const REFRESH_MS = 30_000;

async function pull(): Promise<void> {
  try {
    const res = await fetch(`${getApiUrl()}/free-vip/status`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { enabled?: unknown };
    if (typeof data?.enabled === 'boolean') globalThis.__BR_FREE_VIP__ = data.enabled;
  } catch {
    // API unreachable: keep the last known value (or the build-time env default).
  }
}

/** Node server only: follow the admin Free VIP switch. */
export async function startFreeVipSync(): Promise<void> {
  await pull();
  const timer = setInterval(() => void pull(), REFRESH_MS);
  timer.unref?.();
}
