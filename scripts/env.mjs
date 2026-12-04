import { readFile } from 'node:fs/promises';

export async function loadRuntimeEnv() {
  const fromFile = {};
  try {
    const contents = await readFile('.env', 'utf8');
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || match[1].startsWith('#')) continue;
      let value = match[2].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      fromFile[match[1]] = value;
    }
  } catch {}
  return { ...fromFile, ...process.env };
}

export function createRuntimeConfig(env) {
  return {
    apiBaseUrl: env.VITE_API_BASE_URL || 'http://localhost:8080',
    useMocks: String(env.VITE_USE_MOCKS ?? 'true').toLowerCase() !== 'false',
    idempotencyHeader: env.VITE_IDEMPOTENCY_HEADER || '',
  };
}

export function runtimeConfigScript(config) {
  return `window.VAULT_CONFIG = ${JSON.stringify(config)};`;
}
