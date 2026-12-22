import { ConsoleLogger } from '@nestjs/common';
import { Sentry } from '../instrument';

/** Nest logger that also reports error-level logs (cron jobs, sync failures) to Sentry. */
export class SentryConsoleLogger extends ConsoleLogger {
  error(message: unknown, ...optionalParams: unknown[]): void {
    super.error(message, ...(optionalParams as [string?, string?]));
    const context = typeof optionalParams[optionalParams.length - 1] === 'string'
      ? (optionalParams[optionalParams.length - 1] as string)
      : undefined;
    if (message instanceof Error) {
      Sentry.captureException(message, { tags: { context } });
    } else {
      Sentry.captureMessage(String(message), { level: 'error', tags: { context } });
    }
  }
}
