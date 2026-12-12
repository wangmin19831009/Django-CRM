// Stub for SvelteKit's $app/env/private, which does not exist outside a Vite/SvelteKit build.
// Unset by default, like a server with nothing configured. Module exports are read-only, so a
// test that needs a value calls `setRelaySecret` and clears it with `setRelaySecret(undefined)`.

export let RELAY_SECRET: string | undefined;
export let EDUPLUS_ENABLED: string | undefined;
export let NODE_ENV: string | undefined;

export function setRelaySecret(value: string | undefined) {
  RELAY_SECRET = value;
}

export function setEduPlusConfig(enabled?: string, nodeEnv?: string) {
  EDUPLUS_ENABLED = enabled;
  NODE_ENV = nodeEnv;
}
