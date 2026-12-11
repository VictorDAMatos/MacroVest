export type ThemeMode = 'light' | 'dark' | 'system';
export type Policy = 'standard' | 'economic' | 'emergency';
export type SimulationStatus = 'submitted' | 'processing' | 'completed' | 'degraded' | 'failed' | 'timeout';
export type DataSource = 'mock' | 'api';

export interface IncomeItem {
  id: string;
  name: string;
  amount: number;
  /** Renda fixa (ex.: salário). Ausente em dados antigos: nesse caso é tratada como fixa. */
  fixed?: boolean;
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

export interface ApiScenarioData {
  fixedCurrencySensitive: number;
  variableCurrencySensitive: number;
  fixedHousing: number;
  variableHousing: number;
  detailKnown: boolean;
  fixedEssentialExpenses: number;
  fixedNonEssentialExpenses: number;
  variableEssentialExpenses: number;
  variableNonEssentialExpenses: number;
  fixedCurrencySensitiveEssential: number;
  fixedCurrencySensitiveNonEssential: number;
  variableCurrencySensitiveEssential: number;
  variableCurrencySensitiveNonEssential: number;
  fixedHousingEssential: number;
  fixedHousingNonEssential: number;
  variableHousingEssential: number;
  variableHousingNonEssential: number;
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
  /** Totais auxiliares persistidos pela API para cenários que dependem de categoria. */
  apiScenarioData?: ApiScenarioData;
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
  /** Renda considerada no mês (presente quando o simulador informa o fluxo de caixa). */
  income?: number;
  /** Parcelas de dívidas pagas no mês. */
  debtPayments?: number;
  /** Observação textual enviada pelo backend para o período. */
  observation?: string;
}

export interface ProcessingMetadata {
  durationMs?: number;
  timeout: boolean;
  degraded: boolean;
  defaultValuesUsed: string[];
  notes: string[];
}

export interface ScenarioInputs {
  /** Renda mensal efetivamente considerada no cenário. */
  incomeConsidered: number;
  /** Renda cadastrada que o cenário desconsidera (ex.: salário no desemprego). */
  incomeIgnored: number;
  /** Despesas mensais iniciais após política e cenário (antes de inflação e eventos). */
  expenses: number;
  /** Parcelas mensais de dívidas no primeiro mês. */
  debtPayments: number;
  /** Reservas iniciais consideradas. */
  reserves: number;
}

/**
 * Cópia dos totais do perfil no momento em que a simulação foi solicitada.
 * Opcional para manter compatibilidade com resultados salvos por versões anteriores.
 */
export interface ProfileSnapshot {
  name: string;
  income: number;
  fixedIncome?: number;
  /** Valores efetivamente usados pelo simulador demonstrativo no cenário escolhido. */
  effective?: ScenarioInputs;
  expenses: number;
  essentialExpenses: number;
  debtPayments: number;
  reserves: number;
  debts: number;
}

export interface SimulationResult {
  id: string;
  profileId: string;
  profileSnapshot?: ProfileSnapshot;
  policy: Policy;
  scenarioLabel?: string;
  status: SimulationStatus;
  survivalMonths: number;
  survivalDays: number;
  initialBalance: number;
  finalBalance?: number;
  exhaustionDate?: string;
  /** Verdadeiro quando as reservas não se esgotam no período projetado (modo Mock). */
  sustained?: boolean;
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

export type ExpenseAlertLevel = 'warning' | 'critical';

export interface ExpenseAlertReason {
  code: 'deficit' | 'high-commitment' | 'no-reserve-coverage' | 'low-reserve-coverage';
  title: string;
  detail: string;
}

export interface ExpenseAlert {
  level: ExpenseAlertLevel;
  profileId: string;
  profileName: string;
  income: number;
  /** Despesas fixas + variáveis + parcelas mensais de dívidas. */
  monthlyOutflow: number;
  nonEssentialExpenses: number;
  reserves: number;
  /** Percentual (0–100+) da renda comprometido; null quando não há renda informada. */
  commitmentPct: number | null;
  /** Meses de despesas cobertos pelas reservas; null quando não há despesas. */
  coverageMonths: number | null;
  reasons: ExpenseAlertReason[];
  topCategories: { category: string; amount: number }[];
  /** Muda sempre que os valores relevantes mudam; usada para não repetir o mesmo aviso. */
  signature: string;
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
