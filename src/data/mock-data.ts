import type { FinancialProfile, MonthlyResult, Policy, SimulationResult, UnexpectedEvent } from '../types.js';

const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

export type MockScenario =
  | 'base'
  | 'low-reserve'
  | 'high-commitment'
  | 'unexpected'
  | 'inflation-unavailable'
  | 'currency-devaluation'
  | 'natural-disaster';

export const mockScenarios: { value: MockScenario; label: string; description: string }[] = [
  { value: 'base', label: 'Cenário base', description: 'Condições demonstrativas regulares.' },
  { value: 'low-reserve', label: 'Reserva reduzida', description: 'Uma reserva inicial menor.' },
  { value: 'high-commitment', label: 'Alto comprometimento', description: 'Maior pressão de despesas e dívidas.' },
  { value: 'unexpected', label: 'Evento inesperado', description: 'Um gasto extraordinário é aplicado no período.' },
  { value: 'inflation-unavailable', label: 'Inflação indisponível', description: 'O retorno usa uma premissa padrão sinalizada.' },
  { value: 'currency-devaluation', label: 'Desvalorização da moeda', description: 'Aumento persistente de custos sensíveis ao câmbio, como combustíveis e itens importados.' },
  { value: 'natural-disaster', label: 'Desastre natural', description: 'Danos emergenciais, reparos e custos temporários de moradia ou deslocamento.' },
];

const policyTimelines: Record<Policy, number[]> = {
  standard: [38000, 34500, 30900, 27100, 23200, 19100, 14900, 10500, 6000, 1400, 0],
  economic: [38000, 35000, 31900, 28700, 25400, 22000, 18500, 14900, 11200, 7400, 3500, 0],
  emergency: [38000, 33500, 28800, 23800, 18500, 13000, 7300, 0],
};

const scenarioTimelines: Record<Exclude<MockScenario, 'base'>, number[]> = {
  'low-reserve': [9000, 6100, 3100, 0],
  'high-commitment': [38000, 32600, 26700, 20500, 14000, 7300, 0],
  unexpected: [38000, 34500, 30900, 27100, 15400, 11200, 6900, 2500, 0],
  'inflation-unavailable': [38000, 34500, 30900, 27100, 23200, 19100, 14900, 10500, 6000, 1400, 0],
  'currency-devaluation': [38000, 34000, 29700, 25100, 20200, 15000, 9600, 3900, 0],
  'natural-disaster': [38000, 34500, 30800, 19300, 15300, 11200, 6800, 2500, 0],
};

const policySurvival: Record<Policy, { months: number; days: number }> = {
  standard: { months: 10, days: 19 },
  economic: { months: 11, days: 24 },
  emergency: { months: 7, days: 14 },
};

const expenseFor = (policy: Policy, scenario: MockScenario, month: number): number => {
  const base = scenario === 'high-commitment' ? 5780 : scenario === 'low-reserve' ? 4650 : 4260;
  const policyOffset = policy === 'economic' ? -180 : policy === 'emergency' ? 140 : 0;
  return Math.max(0, base + policyOffset + Math.round(month * 22));
};

const makeMonthlyResults = (balances: number[], policy: Policy, scenario: MockScenario): MonthlyResult[] => {
  const events: UnexpectedEvent[] = scenario === 'unexpected'
    ? [{ id: 'evt-demo-1', description: 'Reparo residencial urgente', impact: 3900, month: 4 }]
    : scenario === 'natural-disaster'
      ? [
          { id: 'evt-disaster-1', description: 'Reparos emergenciais após enchentes e danos estruturais', impact: 8700, month: 3 },
          { id: 'evt-disaster-2', description: 'Moradia temporária e deslocamento', impact: 1800, month: 4 },
        ]
      : [];
  return balances.slice(1).map((endingBalance, index) => {
    const month = index + 1;
    const startingBalance = balances[index];
    const event = events.filter((item) => item.month === month);
    const inflationImpact = scenario === 'inflation-unavailable'
      ? 0
      : scenario === 'currency-devaluation'
        ? 380 + month * 95
        : 62 + month * 11;
    const projectedExpenses = Math.max(0, startingBalance - endingBalance - inflationImpact - event.reduce((sum, item) => sum + item.impact, 0));
    return {
      month,
      label: `Mês ${month}`,
      startingBalance,
      projectedExpenses,
      inflationImpact,
      unexpectedEvents: event,
      endingBalance,
    };
  });
};

export const createMockSimulation = (profile: FinancialProfile, policy: Policy, scenario: MockScenario): SimulationResult => {
  const balances = scenario === 'base' ? policyTimelines[policy] : scenarioTimelines[scenario];
  const initialBalance = balances[0];
  const monthlyResults = makeMonthlyResults(balances, policy, scenario);
  const events = monthlyResults.flatMap((month) => month.unexpectedEvents);
  const survival = scenario === 'base'
    ? policySurvival[policy]
    : {
        months: Math.max(0, balances.length - 2),
        days: scenario === 'unexpected' || scenario === 'natural-disaster'
          ? 11
          : scenario === 'low-reserve'
            ? 8
            : 16,
      };
  const depleted = balances.at(-1) === 0;
  const degraded = scenario === 'inflation-unavailable';
  const inflationSummary = scenario === 'currency-devaluation'
    ? 'Cenário hipotético de desvalorização da moeda: impactos mensais crescentes sobre despesas sensíveis ao câmbio. Os valores são ilustrativos e não representam uma projeção cambial.'
    : scenario === 'natural-disaster'
      ? 'Cenário hipotético de desastre natural: inclui despesas extraordinárias de reparo e custos temporários de moradia e deslocamento. Os valores são ilustrativos.'
      : degraded
        ? 'A fonte de inflação não respondeu. O demonstrativo utilizou uma premissa padrão.'
        : 'Projeção demonstrativa de inflação aplicada aos períodos exibidos.';
  const processingNotes = degraded
    ? ['Dados de inflação indisponíveis na demonstração.', 'O resultado está marcado como degradado.']
    : scenario === 'currency-devaluation'
      ? ['Cenário hipotético de desvalorização cambial com pressão contínua sobre custos.', 'Não representa cotação, previsão econômica ou recomendação financeira.']
      : scenario === 'natural-disaster'
        ? ['Cenário hipotético de enchente com despesas emergenciais e custos temporários adicionais.', 'Os impactos não representam estimativa oficial de danos ou custos de recuperação.']
        : ['Resultado pré-configurado para demonstração da interface.', 'Não representa uma previsão financeira real.'];
  return {
    id: id('mock-sim'),
    profileId: profile.id,
    policy,
    scenarioLabel: scenarioName(scenario),
    status: degraded ? 'degraded' : 'completed',
    survivalMonths: survival.months,
    survivalDays: survival.days,
    initialBalance,
    finalBalance: depleted ? 0 : balances.at(-1),
    exhaustionDate: depleted ? new Date(Date.now() + survival.months * 30 * 86400000).toISOString() : undefined,
    monthlyResults,
    events,
    inflationSummary,
    processing: {
      durationMs: 184 + Math.floor(Math.random() * 290),
      timeout: false,
      degraded,
      defaultValuesUsed: degraded ? ['Inflação padrão demonstrativa'] : [],
      notes: processingNotes,
    },
    dataSource: 'mock',
    completedAt: new Date().toISOString(),
  };
};

export const createEmptyProfile = (): FinancialProfile => ({
  id: id('draft'), name: '', description: '', createdAt: new Date().toISOString(),
  income: [{ id: id('inc'), name: 'Renda principal', amount: 0 }],
  fixedExpenses: [], variableExpenses: [], reserves: [], debts: [],
});

export const makeItemId = (prefix: string): string => id(prefix);

export const profileTotals = (profile: FinancialProfile) => ({
  income: profile.income.reduce((sum, item) => sum + item.amount, 0),
  expenses: [...profile.fixedExpenses, ...profile.variableExpenses].reduce((sum, item) => sum + item.amount, 0),
  reserves: profile.reserves.reduce((sum, item) => sum + item.amount, 0),
  debts: profile.debts.reduce((sum, item) => sum + item.balance, 0),
  debtPayments: profile.debts.reduce((sum, item) => sum + item.monthlyPayment, 0),
});

export const scenarioName = (scenario: MockScenario): string =>
  mockScenarios.find((item) => item.value === scenario)?.label ?? 'Cenário base';
