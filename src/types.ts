export type ThemeMode = 'light' | 'dark' | 'system';
export type Policy = 'standard' | 'economic' | 'emergency';
export type SimulationStatus = 'submitted' | 'processing' | 'completed' | 'degraded' | 'failed' | 'timeout';
export type DataSource = 'mock' | 'api';

export interface IncomeItem {
  id: string;
  name: string;
  amount: number;
}

export interface ExpenseItem {
  id: string;
  name: string;
  amount: number;
  category: string;
  essential: boolean;
}

export interface ReserveItem {
  id: string;
  name: string;
  amount: number;
}

export interface DebtItem {
  id: string;
  name: string;
  balance: number;
  monthlyPayment: number;
}

export interface FinancialProfile {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  income: IncomeItem[];
  fixedExpenses: ExpenseItem[];
  variableExpenses: ExpenseItem[];
  reserves: ReserveItem[];
  debts: DebtItem[];
}

export interface UnexpectedEvent {
  id: string;
  description: string;
  impact: number;
  month: number;
}

export interface MonthlyResult {
  month: number;
  label: string;
  startingBalance: number;
  projectedExpenses: number;
  inflationImpact: number;
  unexpectedEvents: UnexpectedEvent[];
  endingBalance: number;
}

export interface ProcessingMetadata {
  durationMs?: number;
  timeout: boolean;
  degraded: boolean;
  defaultValuesUsed: string[];
  notes: string[];
}

export interface SimulationResult {
  id: string;
  profileId: string;
  policy: Policy;
  scenarioLabel?: string;
  status: SimulationStatus;
  survivalMonths: number;
  survivalDays: number;
  initialBalance: number;
  finalBalance?: number;
  exhaustionDate?: string;
  monthlyResults: MonthlyResult[];
  events: UnexpectedEvent[];
  inflationSummary?: string;
  processing: ProcessingMetadata;
  dataSource: DataSource;
  completedAt: string;
}

export interface SimulationRequest {
  policy: Policy;
}

export interface AccessibilitySettings {
  fontScale: 'normal' | 'large' | 'larger' | 'largest';
  highContrast: boolean;
  reduceMotion: boolean;
}

export interface Preferences {
  theme: ThemeMode;
  accessibility: AccessibilitySettings;
}

export interface AppState {
  page: 'dashboard' | 'profile' | 'simulation' | 'result' | 'settings' | 'help';
  profiles: FinancialProfile[];
  activeProfileId: string | null;
  lastSimulation: SimulationResult | null;
  currentSimulation: SimulationResult | null;
  preferences: Preferences;
}
