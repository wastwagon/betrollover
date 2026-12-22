/**
 * Sentry error reporting. Only active when SENTRY_DSN is set; zero impact otherwise.
 * Must be imported before anything else in main.ts.
 */
import * as Sentry from '@sentry/node';

const dsn = process.env.SENTRY_DSN?.trim();

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
    sendDefaultPii: false,
  });
}

export const sentryEnabled = !!dsn;
export { Sentry };
