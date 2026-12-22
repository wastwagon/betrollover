'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

/**
 * Catches errors in the root layout. Must render its own <html> and <body>
 * because the root layout may have failed.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [fr, setFr] = useState(false);
  useEffect(() => {
    setFr(window.location.pathname === '/fr' || window.location.pathname.startsWith('/fr/'));
  }, []);
  useEffect(() => {
    console.error('Global error:', error?.message || error);
  }, [error]);

  return (
    <html lang={fr ? 'fr' : 'en'}>
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#1e293b' }}>
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 8 }}>{fr ? 'Une erreur est survenue' : 'Something went wrong'}</h1>
          <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>
            {fr ? 'L’application a rencontré une erreur. Essayez d’actualiser la page.' : 'The app encountered an error. Try refreshing the page.'}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              padding: '10px 20px',
              borderRadius: 12,
              fontWeight: 600,
              background: '#10b981',
              color: '#fff',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {fr ? 'Réessayer' : 'Try again'}
          </button>
          <Link
            href={fr ? '/fr' : '/'}
            style={{ marginTop: 12, fontSize: 14, color: '#10b981', textDecoration: 'underline' }}
          >
            {fr ? 'Retour à l’accueil' : 'Go home'}
          </Link>
        </div>
      </body>
    </html>
  );
}
