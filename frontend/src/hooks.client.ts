import type { HandleClientError } from '@sveltejs/kit/hooks';
import { handleErrorWithSentry, replayIntegration } from '@sentry/sveltekit';
import * as Sentry from '@sentry/sveltekit';
import * as env from '$app/env/public';

import { assertIsLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';

// Hydrate with the exact SSR choice, without persisting a browser preference.
const locale = assertIsLocale(document.documentElement.lang);
overwriteGetLocale(() => locale);

const dsn = env.PUBLIC_SENTRY_DSN || '';

Sentry.init({
  dsn,
  enabled: !!dsn,
  tracesSampleRate: 1.0,
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  integrations: [replayIntegration()]
});

const reportError = handleErrorWithSentry<HandleClientError>();

export const handleError: HandleClientError = (input) => {
  if (input.kind === 'app') {
    const { message, status } = input.error;
    if (message && message !== `Error: ${status}`) return { localizedMessage: message };
  }
  return reportError(input);
};
