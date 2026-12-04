export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

interface StoredAccount extends AuthUser {
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface StoredSession extends AuthUser {
  authenticatedAt: string;
}

const ACCOUNTS_KEY = 'vault.auth.accounts.v1';
const SESSION_KEY = 'vault.auth.session.v1';
const ITERATIONS = 120_000;

function readAccounts(): StoredAccount[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed as StoredAccount[] : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: StoredAccount[]): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function derivePasswordHash(password: string, salt: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Este navegador não oferece os recursos criptográficos necessários. Abra o Vault em localhost ou HTTPS.');
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, material, 256);
  return toBase64(new Uint8Array(bits));
}

function createId(): string {
  return `usr-${crypto.randomUUID()}`;
}

function saveSession(user: AuthUser, remember: boolean): void {
  const session: StoredSession = { ...user, authenticatedAt: new Date().toISOString() };
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session));
}

export function readAuthSession(): AuthUser | null {
  const raw = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as StoredSession;
    const account = readAccounts().find((item) => item.id === session.id && item.email === session.email);
    if (!account) {
      clearAuthSession();
      return null;
    }
    return { id: account.id, name: account.name, email: account.email };
  } catch {
    clearAuthSession();
    return null;
  }
}

export function clearAuthSession(): void {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
}

export async function registerLocalAccount(name: string, email: string, password: string, remember: boolean): Promise<AuthUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const accounts = readAccounts();
  if (accounts.some((account) => account.email === normalizedEmail)) {
    throw new Error('Já existe uma conta demonstrativa com este e-mail. Entre ou utilize outro endereço.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordHash = await derivePasswordHash(password, salt);
  const user: AuthUser = { id: createId(), name: name.trim(), email: normalizedEmail };
  accounts.push({ ...user, salt: toBase64(salt), passwordHash, createdAt: new Date().toISOString() });
  writeAccounts(accounts);
  saveSession(user, remember);
  return user;
}

export async function signInLocalAccount(email: string, password: string, remember: boolean): Promise<AuthUser | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const account = readAccounts().find((item) => item.email === normalizedEmail);
  if (!account) return null;
  const hash = await derivePasswordHash(password, fromBase64(account.salt));
  if (hash !== account.passwordHash) return null;
  const user: AuthUser = { id: account.id, name: account.name, email: account.email };
  saveSession(user, remember);
  return user;
}
