'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminHubTabs } from '@/components/admin/AdminHubTabs';

import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { Button } from '@/components/ui/Button';

interface GenerationLog {
  id: number;
  log_date: string;
  status: string;
  predictions_generated: number;
  fixtures_analyzed: number;
  api_requests_used: number;
  errors: string | null;
  execution_time_seconds: number;
  source: string;
  created_at: string;
}

interface Prediction {
  id: number;
  prediction_title: string;
  combined_odds: number;
  stake_units: number;
  confidence_level: string;
  status: string;
  username: string;
  display_name: string;
  avatar_url: string;
  posted_at?: string;
  marketplace_price?: number;
}

function formatPostedAt(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function AdminAiPredictionsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [logs, setLogs] = useState<GenerationLog[]>([]);
  const [todayPredictions, setTodayPredictions] = useState<Prediction[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  const handleSyncToMarketplace = async () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    setSyncing(true);
    setMessage(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/predictions/sync-to-marketplace`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = data.errors?.length
          ? `Synced ${data.synced} to marketplace. ${data.skipped} skipped: ${data.errors.slice(0, 3).join('; ')}`
          : `Synced ${data.synced} predictions to marketplace.`;
        setMessage({ type: data.synced > 0 ? 'success' : 'error', text: msg });
        if (data.synced > 0) await loadData();
      } else {
        setMessage({ type: 'error', text: getApiErrorMessage(data, 'Failed to sync') });
      }
    } catch (e) {
      setMessage({ type: 'error', text: (e as Error).message || 'Failed to sync' });
    } finally {
      setSyncing(false);
    }
  };

  const loadData = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    setLoading(true);
    try {
      const [logsRes, predictionsRes] = await Promise.all([
        fetch(`${getApiUrl()}/admin/predictions/generation-logs?limit=10`, { headers }),
        fetch(`${getApiUrl()}/admin/predictions/today`, { headers }),
      ]);
      if (logsRes.ok) {
        const data = await logsRes.json();
        setLogs(data.logs || []);
      }
      if (predictionsRes.ok) {
        const data = await predictionsRes.json();
        setTodayPredictions(data.predictions || []);
      }
    } catch (e) {
      console.error('AI Predictions load error:', e);
      setMessage({ type: 'error', text: 'Failed to load data' });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleGenerate = async () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    setGenerating(true);
    setMessage(null);
    try {
      const res = await fetch(`${getApiUrl()}/admin/predictions/generate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 202 || data.started) {
        setMessage({
          type: 'success',
          text: getApiErrorMessage(
            data,
            'Prediction generation started. The logs update when it finishes.',
          ),
        });
        window.setTimeout(() => {
          void loadData();
        }, 20000);
        window.setTimeout(() => {
          void loadData();
        }, 70000);
      } else if (res.ok && data.count !== undefined) {
        setMessage({
          type: 'success',
          text: getApiErrorMessage(data, `Generated ${data.count} predictions`),
        });
        await loadData();
      } else {
        setMessage({ type: 'error', text: getApiErrorMessage(data, 'Failed to generate predictions') });
      }
    } catch (e) {
      setMessage({ type: 'error', text: (e as Error).message || 'Failed to generate predictions' });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />
      <main className="admin-main-sibling section-ux-admin-main min-w-0">
        <div className="mb-4">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-2">AI Predictions</h1>
          <p className="text-gray-600 dark:text-gray-400">
            Generate and manage AI tipster predictions. Automatic run is 8:00 PM (Africa/Accra) with a 2:00 AM catch-up.
          </p>
        </div>
        <AdminHubTabs hub="desks" />

        {message && (
          <div
            className={`mb-6 px-4 py-3 rounded-xl ${
              message.type === 'success'
                ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-200'
            }`}
          >
            {message.text}
          </div>
        )}

        {/* Generate Button */}
        <div className="mb-8">
          <Button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="w-full sm:w-auto"
          >
            {generating ? (
              <>
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Generating...
              </>
            ) : (
              'Generate Predictions'
            )}
          </Button>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            Runs automatically at 8:00 PM (Africa/Accra) with a 2:00 AM catch-up. You can also run it manually here.
            Check sync status in Settings.
          </p>
        </div>

        {/* Sync to Marketplace */}
        <div className="mb-8">
          <Button
            type="button"
            onClick={handleSyncToMarketplace}
            disabled={syncing}
            className="w-full sm:w-auto"
          >
            {syncing ? (
              <>
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Syncing...
              </>
            ) : (
              'Sync Predictions to Marketplace'
            )}
          </Button>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            Sync predictions to the marketplace. AI picks are <strong>free</strong> unless the tipster meets minimum ROI
            and win rate in Admin → Settings; then they list at your configured <strong>AI pick price</strong> (GHS),
            with the same purchase protection as human paid picks. Run setup/ai-tipsters first if tipsters have no user link.
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-10 h-10 rounded-full border-4 border-[var(--primary)] border-t-transparent animate-spin" />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Latest Predictions */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Latest Predictions</h2>
              {todayPredictions.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 py-4">
                  No predictions yet. The 8:00 PM run builds the next calendar day. The 2:00 AM catch-up fills today if that run saved nothing.
                </p>
              ) : (
                <div className="space-y-3">
                  {todayPredictions.slice(0, 10).map((p) => (
                    <div
                      key={p.id}
                      className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <Link
                        href="/marketplace"
                        className="flex-1 min-w-0 hover:opacity-80 transition-opacity"
                      >
                        <p className="font-medium text-gray-900 dark:text-white truncate">{p.prediction_title}</p>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          {p.username} · {p.combined_odds.toFixed(2)} odds
                          {p.posted_at && (
                            <span className="ml-2 text-xs">· Posted {formatPostedAt(p.posted_at)}</span>
                          )}
                        </p>
                      </Link>
                      <span className="flex-shrink-0 px-2 py-0.5 text-xs font-medium rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        Free
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Generation Logs */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Generation Logs</h2>
              {logs.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 py-4">No generation logs yet.</p>
              ) : (
                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {logs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm"
                    >
                      <div className="flex flex-col gap-1.5 sm:flex-row sm:justify-between sm:items-start">
                        <span className="font-medium text-gray-900 dark:text-white min-w-0">
                          {new Date(log.log_date).toLocaleDateString()}
                        </span>
                        <span
                          className={`self-start sm:self-auto px-2 py-0.5 rounded text-xs font-medium ${
                            log.status === 'success'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                              : log.status === 'partial'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                              : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <p className="text-gray-600 dark:text-gray-400 mt-1">
                        {log.predictions_generated} predictions · {log.fixtures_analyzed} fixtures · {log.execution_time_seconds}s
                      </p>
                      {log.errors && (
                        <p className="text-red-600 dark:text-red-400 mt-1 text-xs">{log.errors}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-8">
          <Link
            href="/admin/analytics?tab=ai"
            className="text-red-600 dark:text-red-400 hover:underline font-medium"
          >
            → View AI Analytics Dashboard
          </Link>
        </div>
      </main>
    </div>
  );
}
