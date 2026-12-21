/** Backend origin for server-side SEO fetches (matches `app/api/news` route handlers). */
export function getServerBackendOrigin(): string {
  return (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:6001').replace(/\/$/, '');
}

/**
 * True when running `next build` without an explicit backend URL configured
 * (e.g. Docker image builds or local builds without a running API server).
 */
export function shouldSkipBuildBackendFetch(): boolean {
  return (
    process.env.NEXT_PHASE === 'phase-production-build' &&
    !process.env.BACKEND_URL &&
    !process.env.NEXT_PUBLIC_API_URL
  );
}

/** Fetch wrapper that short-circuits cleanly during offline `next build` (avoids ECONNREFUSED noise). */
export async function backendFetch(
  input: string,
  init?: RequestInit & { next?: { revalidate?: number | false; tags?: string[] } },
): Promise<Response | null> {
  if (shouldSkipBuildBackendFetch()) return null;
  try {
    return await fetch(input, init);
  } catch {
    return null;
  }
}
