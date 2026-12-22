'use client';

import { useEffect, useState } from 'react';
import { getApiUrl } from '@/lib/site-config';

export interface CommunityPresence {
  membersOnline: number;
  tipstersOnline: number;
}

const POLL_MS = 45_000;

/** One shared poll for every subscriber (desktop teaser + mobile header icon are mounted together). */
let current: CommunityPresence | null = null;
const listeners = new Set<(p: CommunityPresence | null) => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let lastFetch = 0;

function load(force = false) {
  if (typeof document !== 'undefined' && document.hidden) return;
  if (!force && Date.now() - lastFetch < POLL_MS / 2) return;
  lastFetch = Date.now();
  fetch(`${getApiUrl()}/chat/presence`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d) return;
      current = {
        membersOnline: Number(d.membersOnline ?? d.totalOnline ?? 0),
        tipstersOnline: Number(d.tipstersOnline ?? 0),
      };
      listeners.forEach((fn) => fn(current));
    })
    .catch(() => {});
}

function onVisibility() {
  if (!document.hidden) load();
}

export function useCommunityPresence(): CommunityPresence | null {
  const [presence, setPresence] = useState<CommunityPresence | null>(current);

  useEffect(() => {
    listeners.add(setPresence);
    if (listeners.size === 1) {
      load(true);
      timer = setInterval(() => load(true), POLL_MS);
      document.addEventListener('visibilitychange', onVisibility);
    } else if (current) {
      setPresence(current);
    }
    return () => {
      listeners.delete(setPresence);
      if (listeners.size === 0) {
        if (timer) clearInterval(timer);
        timer = null;
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, []);

  return presence;
}
