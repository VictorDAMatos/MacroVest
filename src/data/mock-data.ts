import type { ExpenseItem, FinancialProfile, MonthlyResult, Policy, ProfileSnapshot, ScenarioInputs, SimulationResult, UnexpectedEvent } from '../types.js';
import { money } from '../utils/format.js';

const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

export type MockScenario =
  | 'unemployment'
  | 'base'
  | 'low-reserve'
  | 'high-commitment'
  | 'unexpected'
  | 'inflation-unavailable'
  | 'currency-devaluation'
  | 'natural-disaster';

export const mockScenarios: { value: MockScenario; label: string; description: string }[] = [
  { value: 'unemployment', label: 'Desemprego (perda da renda fixa)', description: 'A renda fixa (salário) deixa de ser recebida; rendas não fixas continuam.' },
  { value: 'base', label: 'Cenário base', description: 'Renda mantida e despesas regulares, sem eventos extraordinários.' },
  { value: 'low-reserve', label: 'Reserva reduzida', description: 'Renda mantida, mas com uma reserva inicial menor.' },
  { value: 'high-commitment', label: 'Alto comprometimento', description: 'Maior pressão de despesas e parcelas de dívidas, com a renda mantida.' },
  { value: 'unexpected', label: 'Evento inesperado', description: 'Um gasto extraordinário é aplicado no período, com a renda mantida.' },
  { value: 'inflation-unavailable', label: 'Inflação indisponível', description: 'O retorno usa uma premissa padrão de inflação, sinalizada como dado degradado.' },
  { value: 'currency-devaluation', label: 'Desvalorização da moeda', description: 'Alta persistente de custos sensíveis ao câmbio (combustível, alimentos, remédios, itens importados); a renda em reais não acompanha.' },
  { value: 'natural-disaster', label: 'Desastre natural', description: 'Reparos emergenciais e moradia temporária; a renda é mantida.' },
];

/*
 * ---------------------------------------------------------------------------
 * Simulação DEMONSTRATIVA (modo Mock)
 *
 * Projeta mês a mês o fluxo de caixa do perfil selecionado:
 *   saldo = saldo anterior + renda considerada − despesas − inflação − dívidas − eventos
 * usando renda (fixa e não fixa), despesas por categoria e essencialidade, reservas e
 * dívidas (saldo e parcela). Cada cenário altera apenas o que faz sentido para ele.
 *
 * As regras e os números abaixo existem apenas no modo Mock: são ilustrativos e NÃO
 * reproduzem o motor de simulação do backend. No modo API o cálculo é do backend.
 * ---------------------------------------------------------------------------
 */

/** Limite de meses projetados. */
const MOCK_HORIZON_MONTHS = 60;

/** Fração das despesas NÃO essenciais mantida em cada política (as essenciais são sempre mantidas). */
const policyRules: Record<Policy, { nonEssentialShare: number; description: string }> = {
  standard: { nonEssentialShare: 1, description: 'Política padrão: todas as despesas cadastradas são mantidas.' },
  economic: { nonEssentialShare: 0.5, description: 'Política econômica (regra demonstrativa): despesas essenciais integrais e 50% das não essenciais.' },
  emergency: { nonEssentialShare: 0, description: 'Política de emergência (regra demonstrativa): somente despesas essenciais.' },
};

/** Sensibilidade de cada categoria à desvalorização cambial (1 = acompanha totalmente a pressão). */
const currencySensitivity: Record<string, number> = {
  Transporte: 1, Alimentação: 0.6, Saúde: 0.5, Pessoal: 0.5, Lazer: 0.4, Contas: 0.3, Outros: 0.3, Moradia: 0.1,
};
const DEFAULT_SENSITIVITY = 0.3;
/** Alta acumulada (sobre o preço atual) dos itens sensíveis ao câmbio no mês m, com teto. */
const currencyPressure = (month: number): number => Math.min(0.6, 0.05 + 0.015 * month);

interface EventContext { outflow: number; housing: number }

interface ScenarioRules {
  /** all = toda a renda continua; non-fixed-only = a renda fixa (salário) é desconsiderada. */
  incomeRule: 'all' | 'non-fixed-only';
  reserveFactor: number;
  expenseFactor: number;
  /** Multiplicador das parcelas de dívidas. */
  debtFactor: number;
  /** Inflação acumulada sobre as despesas no mês m = inflationBase + inflationGrowth × m (parcelas de dívidas não são reajustadas). */
  inflationBase: number;
  inflationGrowth: number;
  /** Aplica a pressão cambial sobre as categorias sensíveis. */
  currency?: boolean;
  /** A inflação usada é uma premissa padrão porque a fonte não respondeu. */
  inflationIsDefault?: boolean;
  events: (context: EventContext) => { id: string; month: number; description: string; impact: number }[];
  /** Descrição curta do que o cenário altera, exibida antes e depois da execução. */
  effects: string[];
}

const regularInflation = { inflationBase: 0.015, inflationGrowth: 0.0025 };
const baseRules: Omit<ScenarioRules, 'effects'> = {
  incomeRule: 'all', reserveFactor: 1, expenseFactor: 1, debtFactor: 1, ...regularInflation, events: () => [],
};

const scenarioRules: Record<MockScenario, ScenarioRules> = {
  unemployment: {
    ...baseRules, incomeRule: 'non-fixed-only',
    effects: ['A renda fixa (salário) é desconsiderada desde o mês 1.', 'Rendas não marcadas como fixas continuam sendo recebidas.', 'Despesas, parcelas de dívidas e inflação seguem normalmente.'],
  },
  base: { ...baseRules, effects: ['Toda a renda cadastrada continua sendo recebida.', 'Não há eventos extraordinários; apenas inflação regular sobre as despesas.'] },
  'low-reserve': {
    ...baseRules, reserveFactor: 0.25,
    effects: ['As reservas iniciais caem para 25% do valor cadastrado.', 'A renda cadastrada continua sendo recebida.'],
  },
  'high-commitment': {
    ...baseRules, expenseFactor: 1.35, debtFactor: 1.35,
    effects: ['Despesas e parcelas de dívidas ficam 35% maiores que o cadastrado.', 'A renda cadastrada continua sendo recebida.'],
  },
  unexpected: {
    ...baseRules,
    events: ({ outflow }) => [{ id: 'evt-demo-1', month: 4, description: 'Reparo residencial urgente', impact: Math.round(outflow * 0.9) }],
    effects: ['Um gasto extraordinário de 90% das saídas mensais ocorre no mês 4.', 'A renda cadastrada continua sendo recebida.'],
  },
  'inflation-unavailable': {
    ...baseRules, inflationIsDefault: true,
    effects: ['A fonte de inflação não responde: aplica-se uma premissa padrão, sinalizada como dado degradado.', 'A renda cadastrada continua sendo recebida.'],
  },
  'currency-devaluation': {
    ...baseRules, currency: true,
    effects: ['Despesas sensíveis ao câmbio sobem com o tempo (transporte e combustível mais; moradia quase nada).', 'A renda em reais permanece nominalmente igual, perdendo poder de compra.'],
  },
  'natural-disaster': {
    ...baseRules,
    events: ({ outflow, housing }) => [
      { id: 'evt-disaster-repair', month: 3, description: 'Reparos emergenciais após enchentes e danos estruturais', impact: Math.round(outflow * 2) },
      ...[4, 5, 6].map((month) => ({ id: `evt-disaster-housing-${month}`, month, description: 'Moradia temporária e deslocamento', impact: Math.round(Math.max(housing, outflow * 0.25)) })),
    ],
    effects: ['Reparos de emergência equivalentes a 2 meses de saídas no mês 3.', 'Moradia temporária nos meses 4 a 6 (valor da moradia cadastrada ou 25% das saídas, o que for maior).', 'A renda cadastrada continua sendo recebida.'],
  },
};

const cents = (value: number): number => Math.round(value * 100) / 100;
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const isFixedIncome = (item: { fixed?: boolean }): boolean => item.fixed !== false;

export const buildProfileSnapshot = (profile: FinancialProfile): ProfileSnapshot => {
  const totals = profileTotals(profile);
  return {
    name: profile.name,
    income: totals.income,
    fixedIncome: sum(profile.income.filter(isFixedIncome).map((item) => item.amount)),
    expenses: totals.expenses,
    essentialExpenses: [...profile.fixedExpenses, ...profile.variableExpenses].filter((item) => item.essential).reduce((total, item) => total + item.amount, 0),
    debtPayments: totals.debtPayments,
    reserves: totals.reserves,
    debts: totals.debts,
  };
};

/** Reúne tudo o que a projeção usa, para a execução e para a prévia na tela de simulação. */
function prepareSimulation(profile: FinancialProfile, policy: Policy, scenario: MockScenario) {
  const rules = scenarioRules[scenario];
  const policyRule = policyRules[policy];
  const expenses: ExpenseItem[] = [...profile.fixedExpenses, ...profile.variableExpenses];
  const kept = (item: ExpenseItem): number => (item.essential ? item.amount : item.amount * policyRule.nonEssentialShare) * rules.expenseFactor;

  const incomeTotal = sum(profile.income.map((item) => item.amount));
  const incomeConsidered = rules.incomeRule === 'non-fixed-only'
    ? sum(profile.income.filter((item) => !isFixedIncome(item)).map((item) => item.amount))
    : incomeTotal;
  const expensesBase = sum(expenses.map(kept));
  const sensitiveBase = sum(expenses.map((item) => kept(item) * (currencySensitivity[item.category] ?? DEFAULT_SENSITIVITY)));
  const housingBase = sum(expenses.filter((item) => item.category === 'Moradia').map(kept));
  const debts = profile.debts.map((debt) => ({ name: debt.name, remaining: debt.balance, payment: debt.monthlyPayment * rules.debtFactor, balanceKnown: debt.balance > 0 }));
  const debtPayments0 = sum(debts.map((debt) => (debt.balanceKnown ? Math.min(debt.payment, debt.remaining) : debt.payment)));
  const initialBalance = cents(sum(profile.reserves.map((item) => item.amount)) * rules.reserveFactor);
  const inputs: ScenarioInputs = {
    incomeConsidered: cents(incomeConsidered),
    incomeIgnored: cents(incomeTotal - incomeConsidered),
    expenses: cents(expensesBase),
    debtPayments: cents(debtPayments0),
    reserves: initialBalance,
  };
  const events = rules.events({ outflow: expensesBase + debtPayments0, housing: housingBase });
  return { rules, policyRule, incomeConsidered, expensesBase, sensitiveBase, debts, initialBalance, events, inputs };
}

/** Valores que a simulação usará, para exibir antes de executar (modo Mock). */
export const previewScenarioInputs = (profile: FinancialProfile, policy: Policy, scenario: MockScenario): { inputs: ScenarioInputs; effects: string[]; policyNote: string } => {
  const prepared = prepareSimulation(profile, policy, scenario);
  return { inputs: prepared.inputs, effects: prepared.rules.effects, policyNote: prepared.policyRule.description };
};

export const createMockSimulation = (profile: FinancialProfile, policy: Policy, scenario: MockScenario): SimulationResult => {
  const prepared = prepareSimulation(profile, policy, scenario);
  const { rules, policyRule, incomeConsidered, expensesBase, sensitiveBase, initialBalance, inputs } = prepared;
  const snapshot: ProfileSnapshot = { ...buildProfileSnapshot(profile), effective: inputs };
  const debts = prepared.debts.map((debt) => ({ ...debt }));

  const monthlyResults: MonthlyResult[] = [];
  let balance = initialBalance;
  let survivalMonths = 0;
  let survivalDays = 0;
  let depleted = false;
  let allDebtsPaidAt: number | null = null;

  for (let month = 1; month <= MOCK_HORIZON_MONTHS; month += 1) {
    const monthEvents: UnexpectedEvent[] = prepared.events.filter((event) => event.month === month);
    const generalInflation = expensesBase * (rules.inflationBase + rules.inflationGrowth * month);
    const currencyImpact = rules.currency ? sensitiveBase * currencyPressure(month) : 0;
    const inflationImpact = cents(generalInflation + currencyImpact);
    let debtPaid = 0;
    debts.forEach((debt) => {
      if (debt.balanceKnown) {
        const pay = Math.min(debt.payment, debt.remaining);
        debt.remaining = cents(debt.remaining - pay);
        debtPaid += pay;
      } else {
        debtPaid += debt.payment;
      }
    });
    debtPaid = cents(debtPaid);
    if (allDebtsPaidAt === null && debts.length > 0 && debts.every((debt) => debt.balanceKnown && debt.remaining <= 0)) allDebtsPaidAt = month;
    const cost = expensesBase + inflationImpact + debtPaid + sum(monthEvents.map((event) => event.impact));
    const deficit = cost - incomeConsidered;
    const startingBalance = balance;
    if (deficit <= 0 || startingBalance >= deficit) {
      balance = cents(startingBalance - deficit);
      survivalMonths += 1;
    } else {
      survivalDays = Math.min(29, Math.floor((startingBalance / deficit) * 30));
      balance = 0;
      depleted = true;
    }
    monthlyResults.push({
      month,
      label: `Mês ${month}`,
      startingBalance,
      projectedExpenses: cents(expensesBase),
      inflationImpact,
      unexpectedEvents: monthEvents,
      endingBalance: balance,
      income: cents(incomeConsidered),
      debtPayments: debtPaid,
    });
    if (depleted) break;
  }

  const degraded = scenario === 'inflation-unavailable';
  const inflationSummary = scenario === 'currency-devaluation'
    ? 'Cenário hipotético de desvalorização da moeda: a pressão sobre transporte, alimentação, saúde e demais itens sensíveis ao câmbio cresce mês a mês e está somada à inflação. Os valores são ilustrativos e não representam uma projeção cambial.'
    : scenario === 'natural-disaster'
      ? 'Cenário hipotético de desastre natural: inclui reparos de emergência e custos temporários de moradia e deslocamento, além da inflação regular. Os valores são ilustrativos.'
      : degraded
        ? 'A fonte de inflação não respondeu. O demonstrativo utilizou uma premissa padrão de inflação.'
        : 'Projeção demonstrativa de inflação aplicada às despesas dos períodos exibidos.';

  const debtsWithoutBalance = prepared.debts.filter((debt) => !debt.balanceKnown && debt.payment > 0);
  const processingNotes = [
    `Resultado demonstrativo calculado neste navegador com os dados do perfil “${snapshot.name}”. Não representa uma previsão financeira real.`,
    ...rules.effects,
    policyRule.description,
    ...(inputs.incomeIgnored > 0 ? [`Renda desconsiderada neste cenário: ${money(inputs.incomeIgnored)} por mês.`] : []),
    ...(allDebtsPaidAt !== null ? [`As dívidas com saldo informado foram quitadas no mês ${allDebtsPaidAt}; a partir daí as parcelas deixam de ser pagas.`] : []),
    ...(debtsWithoutBalance.length ? [`Dívida(s) sem saldo informado (${debtsWithoutBalance.map((debt) => debt.name || 'sem nome').join(', ')}): a parcela foi mantida em todos os meses.`] : []),
    ...(depleted ? [] : [`As reservas não se esgotaram dentro do horizonte demonstrativo de ${MOCK_HORIZON_MONTHS} meses.`]),
    'Não considera impostos, rescisão, seguro-desemprego, 13º salário, juros das dívidas nem reajustes de renda.',
    ...(degraded ? ['Dados de inflação indisponíveis na demonstração.', 'O resultado está marcado como degradado.'] : []),
  ];

  const elapsedDays = survivalMonths * 30 + survivalDays;
  return {
    id: id('mock-sim'),
    profileId: profile.id,
    profileSnapshot: snapshot,
    policy,
    scenarioLabel: scenarioName(scenario),
    status: degraded ? 'degraded' : 'completed',
    survivalMonths,
    survivalDays,
    initialBalance,
    finalBalance: balance,
    exhaustionDate: depleted ? new Date(Date.now() + elapsedDays * 86400000).toISOString() : undefined,
    sustained: !depleted,
    monthlyResults,
    events: monthlyResults.flatMap((month) => month.unexpectedEvents),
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
  income: [{ id: id('inc'), name: 'Renda principal', amount: 0, fixed: true }],
  fixedExpenses: [], variableExpenses: [], reserves: [], debts: [],
});

export const makeItemId = (prefix: string): string => id(prefix);

export const profileTotals = (profile: FinancialProfile) => ({
  income: profile.income.reduce((total, item) => total + item.amount, 0),
  expenses: [...profile.fixedExpenses, ...profile.variableExpenses].reduce((total, item) => total + item.amount, 0),
  reserves: profile.reserves.reduce((total, item) => total + item.amount, 0),
  debts: profile.debts.reduce((total, item) => total + item.balance, 0),
  debtPayments: profile.debts.reduce((total, item) => total + item.monthlyPayment, 0),
});

export const scenarioName = (scenario: MockScenario): string =>
  mockScenarios.find((item) => item.value === scenario)?.label ?? 'Cenário base';
