import type { AccessibilitySettings, FinancialProfile, Preferences, SimulationResult } from '../types.js';

const KEYS = {
  profiles: 'vault.mock.profiles.v1',
  apiProfiles: 'vault.api.profiles.v1',
  profilesInitialized: 'vault.mock.profiles.initialized.v1',
  activeProfileId: 'vault.activeProfileId.v1',
  drafts: 'vault.profile.drafts.v1',
  lastSimulation: 'vault.lastSimulation.v1',
  preferences: 'vault.preferences.v1',
  expenseAlertAcks: 'vault.expenseAlerts.acknowledged.v1',
} as const;

let storageScope = 'guest';
const scopedKey = (key: string): string => `${key}.${storageScope}`;

export const setStorageScope = (scope: string): void => {
  storageScope = scope.replace(/[^a-zA-Z0-9_-]/g, '_') || 'guest';
};

const safeParse = <T>(raw: string | null, fallback: T): T => {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
};

export const readProfiles = (fallback: FinancialProfile[]): FinancialProfile[] =>
  safeParse(localStorage.getItem(scopedKey(KEYS.profiles)), fallback);

export const writeProfiles = (profiles: FinancialProfile[]): void => {
  localStorage.setItem(scopedKey(KEYS.profiles), JSON.stringify(profiles));
  localStorage.setItem(scopedKey(KEYS.profilesInitialized), 'true');
};

/** Cache local dos perfis criados/consultados na API; separado dos perfis demonstrativos. */
export const readApiProfiles = (fallback: FinancialProfile[] = []): FinancialProfile[] =>
  safeParse(localStorage.getItem(scopedKey(KEYS.apiProfiles)), fallback);

export const writeApiProfiles = (profiles: FinancialProfile[]): void =>
  localStorage.setItem(scopedKey(KEYS.apiProfiles), JSON.stringify(profiles));

export const hasInitializedProfiles = (): boolean =>
  localStorage.getItem(scopedKey(KEYS.profilesInitialized)) === 'true';

export const markProfilesInitialized = (): void =>
  localStorage.setItem(scopedKey(KEYS.profilesInitialized), 'true');

export const readActiveProfileId = (): string | null =>
  localStorage.getItem(scopedKey(KEYS.activeProfileId));

export const writeActiveProfileId = (profileId: string | null): void => {
  if (profileId) localStorage.setItem(scopedKey(KEYS.activeProfileId), profileId);
  else localStorage.removeItem(scopedKey(KEYS.activeProfileId));
};

export const readDraft = (): FinancialProfile | null =>
  safeParse<FinancialProfile | null>(localStorage.getItem(scopedKey(KEYS.drafts)), null);

export const writeDraft = (draft: FinancialProfile): void =>
  localStorage.setItem(scopedKey(KEYS.drafts), JSON.stringify(draft));

export const readLastSimulation = (): SimulationResult | null =>
  safeParse<SimulationResult | null>(localStorage.getItem(scopedKey(KEYS.lastSimulation)), null);

export const writeLastSimulation = (result: SimulationResult | null): void => {
  if (result) localStorage.setItem(scopedKey(KEYS.lastSimulation), JSON.stringify(result));
  else localStorage.removeItem(scopedKey(KEYS.lastSimulation));
};

/**
 * Avisos de despesas elevadas já reconhecidos pelo usuário: perfil → assinatura do aviso.
 * Enquanto os valores do perfil não mudam, a assinatura é a mesma e o pop-up não reaparece.
 */
const readExpenseAlertAcks = (): Record<string, string> =>
  safeParse<Record<string, string>>(localStorage.getItem(scopedKey(KEYS.expenseAlertAcks)), {});

export const readExpenseAlertAck = (profileId: string): string | null =>
  readExpenseAlertAcks()[profileId] ?? null;

export const writeExpenseAlertAck = (profileId: string, signature: string): void =>
  localStorage.setItem(scopedKey(KEYS.expenseAlertAcks), JSON.stringify({ ...readExpenseAlertAcks(), [profileId]: signature }));

export const clearExpenseAlertAck = (profileId: string): void => {
  const { [profileId]: _removed, ...rest } = readExpenseAlertAcks();
  localStorage.setItem(scopedKey(KEYS.expenseAlertAcks), JSON.stringify(rest));
};

const defaultAccessibility: AccessibilitySettings = {
  fontScale: 'normal', highContrast: false, reduceMotion: false,
};

export const defaultPreferences: Preferences = { theme: 'system', accessibility: defaultAccessibility };

export const readPreferences = (): Preferences => {
  const saved = safeParse<Partial<Preferences>>(localStorage.getItem(KEYS.preferences), {});
  return {
    theme: saved.theme === 'light' || saved.theme === 'dark' || saved.theme === 'system' ? saved.theme : 'system',
    accessibility: { ...defaultAccessibility, ...(saved.accessibility ?? {}) },
  };
};

export const writePreferences = (preferences: Preferences): void =>
  localStorage.setItem(KEYS.preferences, JSON.stringify(preferences));
