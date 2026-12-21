import { shouldSkipBuildBackendFetch } from '@/lib/seo/server-backend';
import { getApiUrl } from '@/lib/site-config';

const REFRESH_MS = 30_000;

/** Re-read the admin Free VIP switch from the API into this server process. */
export async function pullFreeVipStatus(): Promise<boolean | null> {
  if (shouldSkipBuildBackendFetch()) return null;
  try {
    const res = await fetch(`${getApiUrl()}/free-vip/status`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { enabled?: unknown };
    if (typeof data?.enabled !== 'boolean') return null;
    globalThis.__BR_FREE_VIP__ = data.enabled;
    return data.enabled;
  } catch {
    // API unreachable: keep the last known value (or the build-time env default).
    return null;
  }
}

/** Node server only: follow the admin Free VIP switch. */
export async function startFreeVipSync(): Promise<void> {
  await pullFreeVipStatus();
  const timer = setInterval(() => void pullFreeVipStatus(), REFRESH_MS);
  timer.unref?.();
}
