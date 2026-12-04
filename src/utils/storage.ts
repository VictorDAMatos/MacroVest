import type { AccessibilitySettings, FinancialProfile, Preferences, SimulationResult } from '../types.js';

const KEYS = {
  profiles: 'vault.mock.profiles.v1',
  drafts: 'vault.profile.drafts.v1',
  lastSimulation: 'vault.lastSimulation.v1',
  preferences: 'vault.preferences.v1',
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

export const writeProfiles = (profiles: FinancialProfile[]): void =>
  localStorage.setItem(scopedKey(KEYS.profiles), JSON.stringify(profiles));

export const readDraft = (): FinancialProfile | null =>
  safeParse<FinancialProfile | null>(localStorage.getItem(scopedKey(KEYS.drafts)), null);

export const writeDraft = (draft: FinancialProfile): void =>
  localStorage.setItem(scopedKey(KEYS.drafts), JSON.stringify(draft));

export const readLastSimulation = (): SimulationResult | null =>
  safeParse<SimulationResult | null>(localStorage.getItem(scopedKey(KEYS.lastSimulation)), null);

export const writeLastSimulation = (result: SimulationResult): void =>
  localStorage.setItem(scopedKey(KEYS.lastSimulation), JSON.stringify(result));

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
