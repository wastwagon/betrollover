'use client';

import { useCallback, useEffect, useState } from 'react';
import { getApiUrl } from '@/lib/site-config';
import { useAppFeedback } from '@/components/feedback/AppFeedback';

interface SwitchState {
  enabled: boolean;
  source: 'admin' | 'env';
  envDefault: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  vipSetupOk?: boolean;
  telegramSynced?: boolean;
}

/** Admin runtime switch: Free VIP (open house slips) vs paid VIP subscriptions. No redeploy needed. */
export function AdminFreeVipSwitch() {
  const { notify, askConfirm } = useAppFeedback();
  const [state, setState] = useState<SwitchState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  useEffect(() => {
    fetch(`${getApiUrl()}/free-vip/admin/switch`, { headers: authHeaders() })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setState((await r.json()) as SwitchState);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [authHeaders]);

  const flip = async () => {
    if (!state) return;
    const next = !state.enabled;
    const question = next
      ? 'Turn Free VIP back on? House VIP slips become free for everyone and paid VIP checkout is hidden.'
      : 'Turn on paid VIP? AccaSure1X2 slips go behind the VIP subscription and subscription pages come back.';
    if (!(await askConfirm(question))) return;
    setSaving(true);
    setError(null);
    setNote(null);
    try {
      const r = await fetch(`${getApiUrl()}/free-vip/admin/switch`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ enabled: next }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = (await r.json()) as SwitchState;
      setState(data);
      globalThis.__BR_FREE_VIP__ = data.enabled;
      void fetch('/api/free-vip-sync', { method: 'POST' }).catch(() => {});
      await fetch('/api/free-vip-sync', { method: 'POST' }).catch(() => null);
      const extras = [
        data.vipSetupOk ? 'VIP setup re-run' : 'VIP setup failed — run it from Sure · Two-Fold',
        data.telegramSynced ? 'Telegram About synced' : 'Telegram About not synced',
      ];
      setNote(`Saved. Other servers follow within ~30 seconds. ${extras.join(' · ')}.`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  if (error && !state) {
    return <p className="mb-4 text-xs text-red-600 dark:text-red-400">VIP mode switch unavailable ({error}).</p>;
  }
  if (!state) return null;

  return (
    <section className="mb-6 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">
            VIP mode: {state.enabled ? 'Free VIP' : 'Paid VIP'}
          </h2>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            {state.enabled
              ? 'AccaSure1X2 slips are free for everyone, pinned in Tips of the Day and posted to the free Telegram channel.'
              : 'AccaSure1X2 slips are behind the VIP subscription; subscription pages are visible.'}{' '}
            {state.source === 'admin'
              ? `Set by ${state.updatedBy ?? 'admin'}${state.updatedAt ? ` · ${new Date(state.updatedAt).toLocaleString()}` : ''}.`
              : `Using server default (FREE_VIP_ENABLED=${state.envDefault ? 'true' : 'false'}).`}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={state.enabled}
          onClick={flip}
          disabled={saving}
          className="rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-1.5 text-sm font-medium text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50"
        >
          {saving ? 'Saving…' : state.enabled ? 'Switch to paid VIP' : 'Switch to Free VIP'}
        </button>
      </div>
      {note ? (
        <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
          {note}{' '}
          <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
            Reload page
          </button>
        </p>
      ) : null}
      {error ? <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </section>
  );
}
