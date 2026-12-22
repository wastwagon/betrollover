'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/context/LanguageContext';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

type Status = { enabled: boolean; backupCodesRemaining: number };
type Step = 'idle' | 'setup' | 'backup' | 'disable';

function authHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export function TwoFactorSection() {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [secret, setSecret] = useState('');
  const [otpauthUrl, setOtpauthUrl] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`${getApiUrl()}/auth/2fa/status`, { headers: authHeaders() }).catch(() => null);
    if (res?.ok) setStatus(await res.json());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const call = async (path: string, body?: object) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${getApiUrl()}/auth/2fa/${path}`, {
        method: 'POST',
        headers: authHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(getApiErrorMessage(data, t('profile.twofa_failed')));
        return null;
      }
      return data;
    } catch {
      setError(t('profile.twofa_failed'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const startSetup = async () => {
    const data = await call('setup');
    if (!data) return;
    setSecret(data.secret);
    setOtpauthUrl(data.otpauthUrl);
    setCode('');
    setStep('setup');
  };

  const confirmEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await call('enable', { code: code.trim() });
    if (!data) return;
    setBackupCodes(data.backupCodes ?? []);
    setSecret('');
    setCode('');
    setStep('backup');
    void load();
  };

  const confirmDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await call('disable', { code: code.trim() });
    if (!data) return;
    setCode('');
    setStep('idle');
    void load();
  };

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(backupCodes.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable; codes remain visible */
    }
  };

  const cancel = () => {
    setStep('idle');
    setCode('');
    setError('');
    setSecret('');
  };

  if (!status) return null;

  return (
    <section className="ios-grouped-section p-5 min-w-0">
      <h2 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">{t('profile.twofa_title')}</h2>

      {step === 'backup' ? (
        <div className="space-y-3">
          <p className="font-semibold text-[var(--text)]">{t('profile.twofa_backup_title')}</p>
          <p className="text-sm text-[var(--text-muted)]">{t('profile.twofa_backup_desc')}</p>
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
            {backupCodes.map((c) => (
              <li key={c} className="rounded-sm bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-center">{c}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button type="button" size="md" variant="secondary" onClick={copyCodes}>
              {copied ? t('profile.twofa_copied') : t('profile.twofa_copy')}
            </Button>
            <Button type="button" size="md" onClick={() => { setBackupCodes([]); setStep('idle'); }}>
              {t('profile.twofa_backup_done')}
            </Button>
          </div>
        </div>
      ) : step === 'setup' ? (
        <form onSubmit={confirmEnable} className="space-y-3">
          <p className="text-sm text-[var(--text-muted)]">{t('profile.twofa_step1')}</p>
          <p className="font-mono text-sm break-all rounded-sm bg-[var(--bg)] border border-[var(--border)] px-3 py-2 select-all">{secret.replace(/(.{4})/g, '$1 ').trim()}</p>
          <a href={otpauthUrl} className="inline-block text-sm font-medium text-[var(--primary)] hover:underline">{t('profile.twofa_open_app')}</a>
          <Input
            label={t('profile.twofa_step2')}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="123456"
            required
          />
          {error && <p className="text-sm text-[var(--destructive)]">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="md" disabled={busy || code.trim().length !== 6}>{t('profile.twofa_confirm')}</Button>
            <Button type="button" size="md" variant="secondary" onClick={cancel}>{t('profile.twofa_cancel')}</Button>
          </div>
        </form>
      ) : step === 'disable' ? (
        <form onSubmit={confirmDisable} className="space-y-3">
          <p className="text-sm text-[var(--text-muted)]">{t('profile.twofa_disable_prompt')}</p>
          <Input
            label={t('auth.twofa_code')}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            maxLength={16}
            required
          />
          {error && <p className="text-sm text-[var(--destructive)]">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="md" variant="destructive" disabled={busy || code.trim().length < 6}>{t('profile.twofa_disable')}</Button>
            <Button type="button" size="md" variant="secondary" onClick={cancel}>{t('profile.twofa_cancel')}</Button>
          </div>
        </form>
      ) : status.enabled ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--text)]">{t('profile.twofa_on_desc')}</p>
          <p className="text-xs text-[var(--text-muted)]">{t('profile.twofa_backup_left', { count: String(status.backupCodesRemaining) })}</p>
          <Button type="button" size="md" variant="secondary" onClick={() => { setStep('disable'); setError(''); }}>{t('profile.twofa_disable')}</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-[var(--text-muted)]">{t('profile.twofa_off_desc')}</p>
          {error && <p className="text-sm text-[var(--destructive)]">{error}</p>}
          <Button type="button" size="md" onClick={startSetup} disabled={busy}>{t('profile.twofa_enable')}</Button>
        </div>
      )}
    </section>
  );
}
