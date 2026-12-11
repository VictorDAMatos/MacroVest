import type { DataSource, FinancialProfile, MonthlyResult, Policy, SimulationResult, SimulationStatus, UnexpectedEvent } from '../types.js';
import { ApiError } from './errors.js';

type RuntimeConfig = { apiBaseUrl?: string; useMocks?: boolean };
const runtimeConfig = (window as Window & { VAULT_CONFIG?: RuntimeConfig }).VAULT_CONFIG ?? {};
export const API_BASE_URL = (runtimeConfig.apiBaseUrl ?? 'http://localhost:8080').replace(/\/$/, '');
export const USE_MOCKS = runtimeConfig.useMocks ?? true;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const pick = (record: Record<string, unknown>, keys: string[], fallback?: unknown): unknown => {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return fallback;
};

const asNumber = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const asString = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback;
const unwrapData = (raw: unknown): Record<string, unknown> => {
  if (!isRecord(raw)) return {};
  return isRecord(raw.data) ? raw.data : raw;
};

const apiId = (raw: unknown): string => {
  if (!isRecord(raw)) return '';
  const value = pick(raw, ['id', 'perfilId', 'idPerfil', 'simulationId', 'idSimulacao', 'simulacaoId']);
  return value === undefined || value === null ? '' : String(value);
};

const simulationId = (raw: unknown): string => {
  if (!isRecord(raw)) return '';
  const value = pick(raw, ['simulacaoId', 'simulationId', 'idSimulacao', 'id']);
  return value === undefined || value === null ? '' : String(value);
};

const API_POLICY: Record<Policy, string> = {
  standard: 'PADRAO',
  economic: 'ECONOMICA',
  emergency: 'EMERGENCIA',
};

const API_SCENARIO = {
  unemployment: 'DESEMPREGO',
  base: 'BASE',
  'low-reserve': 'RESERVA_REDUZIDA',
  'high-commitment': 'ALTO_COMPROMETIMENTO',
  unexpected: 'EVENTO_INESPERADO',
  'inflation-unavailable': 'INFLACAO_INDISPONIVEL',
  'currency-devaluation': 'DESVALORIZACAO_MOEDA',
  'natural-disaster': 'DESASTRE_NATURAL',
} as const;

const SCENARIO_LABELS: Record<keyof typeof API_SCENARIO, string> = {
  unemployment: 'Desemprego (perda da renda fixa)',
  base: 'Cenário base',
  'low-reserve': 'Reserva reduzida',
  'high-commitment': 'Alto comprometimento',
  unexpected: 'Evento inesperado',
  'inflation-unavailable': 'Inflação indisponível',
  'currency-devaluation': 'Desvalorização da moeda',
  'natural-disaster': 'Desastre natural',
};

const policyFromApi = (value: unknown, fallback: Policy): Policy => {
  const normalized = asString(value).trim().toUpperCase();
  if (normalized === 'PADRAO' || normalized === 'STANDARD') return 'standard';
  if (normalized === 'ECONOMICA' || normalized === 'ECONOMIC') return 'economic';
  if (normalized === 'EMERGENCIA' || normalized === 'EMERGENCY') return 'emergency';
  return fallback;
};

const createIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `vault-${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
};

const PENDING_SIMULATION_KEY = 'vault.api.pending-simulation.v1';
type PendingSimulation = { profileId: string; policy: Policy; scenario: keyof typeof API_SCENARIO; key: string };

const readPendingSimulation = (): PendingSimulation | null => {
  try {
    const value = sessionStorage.getItem(PENDING_SIMULATION_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<PendingSimulation>;
    return typeof parsed.profileId === 'string' && typeof parsed.policy === 'string'
      && typeof parsed.scenario === 'string' && typeof parsed.key === 'string'
      ? parsed as PendingSimulation
      : null;
  } catch { return null; }
};

const writePendingSimulation = (pending: PendingSimulation): void => {
  try { sessionStorage.setItem(PENDING_SIMULATION_KEY, JSON.stringify(pending)); } catch { /* A memória da sessão continua protegendo a execução atual. */ }
};

const clearPendingSimulation = (): void => {
  try { sessionStorage.removeItem(PENDING_SIMULATION_KEY); } catch { /* Armazenamento de sessão indisponível. */ }
};

const adaptEvent = (value: unknown, index: number): UnexpectedEvent => {
  const item = isRecord(value) ? value : {};
  return {
    id: asString(pick(item, ['id', 'eventId', 'idEvento']), `event-${index + 1}`),
    description: asString(pick(item, ['description', 'descricao', 'nome']), 'Evento sem descrição'),
    impact: asNumber(pick(item, ['impact', 'impacto', 'valorImpacto', 'impactoFinanceiro'])),
    month: asNumber(pick(item, ['month', 'mes', 'periodo', 'mesOcorrencia']), index + 1),
  };
};

const adaptMonthly = (value: unknown, index: number): MonthlyResult => {
  const item = isRecord(value) ? value : {};
  const month = asNumber(pick(item, ['month', 'mes', 'periodo']), index + 1);
  const observation = asString(pick(item, ['observation', 'observacao']));
  const eventRows = pick(item, ['unexpectedEvents', 'eventosInesperados', 'eventos'], []);
  const aggregateEventImpact = asNumber(pick(item, ['eventImpact', 'impactoEventos']));
  const events = Array.isArray(eventRows) && eventRows.length > 0
    ? eventRows.map(adaptEvent)
    : aggregateEventImpact !== 0
      ? [{
          id: `event-month-${month}`,
          description: observation || 'Impacto agregado de eventos inesperados; o backend não retorna cada evento separadamente.',
          impact: aggregateEventImpact,
          month,
        }]
      : [];

  return {
    month,
    label: asString(pick(item, ['label', 'rotulo', 'referencia']), `Mês ${month}`),
    startingBalance: asNumber(pick(item, ['startingBalance', 'saldoInicial', 'saldoInicialReservas'])),
    projectedExpenses: asNumber(pick(item, ['projectedExpenses', 'despesasProjetadas', 'despesas', 'gastoCalculado'])),
    inflationImpact: asNumber(pick(item, ['inflationImpact', 'impactoInflacao', 'inflacao'])),
    unexpectedEvents: events,
    endingBalance: asNumber(pick(item, ['endingBalance', 'saldoFinal', 'saldoFinalReservas'])),
    income: pick(item, ['rendaConsiderada', 'income', 'renda']) === undefined ? undefined : asNumber(pick(item, ['rendaConsiderada', 'income', 'renda'])),
    debtPayments: pick(item, ['pagamentosDividas', 'debtPayments', 'parcelasDividas']) === undefined ? undefined : asNumber(pick(item, ['pagamentosDividas', 'debtPayments', 'parcelasDividas'])),
    observation: observation || undefined,
  };
};

const PROFILE_ID_KEYS = ['id', 'perfilId', 'idPerfil'];
const PROFILE_TOTAL_KEYS = ['rendaMensal', 'reservaTotal', 'despesasFixas', 'despesasVariaveis'];
const PROFILE_ARRAY_KEYS = ['income', 'renda', 'fontesRenda', 'fixedExpenses', 'despesasFixas', 'variableExpenses', 'despesasVariaveis', 'reserves', 'reservas', 'debts', 'dividas'];
const PROFILE_KNOWN_KEYS = [
  ...PROFILE_ID_KEYS, 'data', 'name', 'nome', 'identificador', 'description', 'descricao', 'createdAt', 'criadoEm', 'dataCriacao',
  ...PROFILE_ARRAY_KEYS, 'rendaMensal', 'reservaTotal', 'rendaFixaMensal', 'rendaVariavelMensal', 'despesasSensibilidadeCambioFixas', 'despesasSensibilidadeCambioVariaveis', 'despesasMoradiaFixas', 'despesasMoradiaVariaveis', 'detalhamentoCenario',
];

/** Resume os campos recebidos e reconhece tanto o DTO consolidado da Fase 4 quanto respostas antigas com listas. */
export const describeProfileResponse = (raw: unknown): { keys: string[]; described: string[]; unmapped: string[]; hasFinancialData: boolean } => {
  const data = unwrapData(raw);
  const keys = Object.keys(data);
  const kind = (value: unknown): string => Array.isArray(value) ? 'lista' : value === null ? 'nulo' : typeof value === 'number' ? 'número' : typeof value === 'string' ? 'texto' : typeof value === 'boolean' ? 'booleano' : 'objeto';
  const hasAggregateDto = PROFILE_TOTAL_KEYS.every((key) => Object.prototype.hasOwnProperty.call(data, key) && Number.isFinite(Number(data[key])));
  const hasLegacyLists = PROFILE_ARRAY_KEYS.some((key) => Array.isArray(data[key]));
  return {
    keys,
    described: keys.map((key) => `${key} (${kind(data[key])})`),
    unmapped: keys.filter((key) => !PROFILE_KNOWN_KEYS.includes(key)),
    hasFinancialData: hasAggregateDto || hasLegacyLists,
  };
};

export const adaptProfileResponse = (raw: unknown, fallback?: FinancialProfile): FinancialProfile => {
  const data = unwrapData(raw);
  const base = fallback;
  const id = apiId(data) || base?.id || '';
  const mapRows = <T>(rows: unknown, mapper: (entry: unknown, index: number) => T, fallbackRows: T[]): T[] =>
    Array.isArray(rows) ? rows.map(mapper) : fallbackRows;
  const aggregateRow = (idValue: string, name: string, amount: unknown, extra: Record<string, unknown> = {}): Record<string, unknown>[] => [
    { id: idValue, name, amount: asNumber(amount), ...extra },
  ];

  const hasSplitIncome = data.rendaFixaMensal !== undefined || data.rendaVariavelMensal !== undefined;
  const incomeRows = Array.isArray(pick(data, ['income', 'renda', 'fontesRenda']))
    ? pick(data, ['income', 'renda', 'fontesRenda'])
    : base?.income?.length ? base.income
      : hasSplitIncome
        ? [
            ...((asNumber(data.rendaFixaMensal) > 0) ? aggregateRow('api-income-fixed', 'Renda fixa (API)', data.rendaFixaMensal, { fixed: true }) : []),
            ...((asNumber(data.rendaVariavelMensal) > 0) ? aggregateRow('api-income-variable', 'Renda variável (API)', data.rendaVariavelMensal, { fixed: false }) : []),
          ]
        : data.rendaMensal !== undefined ? aggregateRow('api-income-total', 'Renda mensal total (API)', data.rendaMensal, { fixed: true }) : [];
  const fixedRows = Array.isArray(pick(data, ['fixedExpenses', 'despesasFixas']))
    ? pick(data, ['fixedExpenses', 'despesasFixas'])
    : base?.fixedExpenses?.length ? base.fixedExpenses
      : data.despesasFixas !== undefined ? aggregateRow('api-fixed-total', 'Despesas fixas consolidadas (API)', data.despesasFixas, { category: 'Total informado pelo backend', essential: false }) : [];
  const variableRows = Array.isArray(pick(data, ['variableExpenses', 'despesasVariaveis']))
    ? pick(data, ['variableExpenses', 'despesasVariaveis'])
    : base?.variableExpenses?.length ? base.variableExpenses
      : data.despesasVariaveis !== undefined ? aggregateRow('api-variable-total', 'Despesas variáveis consolidadas (API)', data.despesasVariaveis, { category: 'Total informado pelo backend', essential: false }) : [];
  const reserveRows = Array.isArray(pick(data, ['reserves', 'reservas']))
    ? pick(data, ['reserves', 'reservas'])
    : base?.reserves?.length ? base.reserves
      : data.reservaTotal !== undefined ? aggregateRow('api-reserve-total', 'Reserva total (API)', data.reservaTotal) : [];
  const responseDebts = pick(data, ['debts', 'dividas']);
  const debtRows = base?.debts?.length ? base.debts : responseDebts ?? [];

  return {
    id,
    name: asString(pick(data, ['name', 'nome', 'identificador']), base?.name ?? 'Perfil consultado'),
    description: asString(pick(data, ['description', 'descricao']), base?.description ?? 'Dados financeiros consolidados retornados pelo backend.'),
    createdAt: asString(pick(data, ['createdAt', 'criadoEm', 'dataCriacao']), base?.createdAt ?? new Date().toISOString()),
    income: mapRows(incomeRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `income-${index}`), name: asString(pick(item, ['name', 'nome']), 'Renda'), amount: asNumber(pick(item, ['amount', 'valor'])), fixed: Boolean(pick(item, ['fixed', 'fixa', 'rendaFixa'], true)) };
    }, base?.income ?? []),
    fixedExpenses: mapRows(fixedRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `fixed-${index}`), name: asString(pick(item, ['name', 'nome']), 'Despesa fixa'), amount: asNumber(pick(item, ['amount', 'valor'])), category: asString(pick(item, ['category', 'categoria']), 'Total informado pelo backend'), essential: Boolean(pick(item, ['essential', 'essencial'], false)) };
    }, base?.fixedExpenses ?? []),
    variableExpenses: mapRows(variableRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `variable-${index}`), name: asString(pick(item, ['name', 'nome']), 'Despesa variável'), amount: asNumber(pick(item, ['amount', 'valor'])), category: asString(pick(item, ['category', 'categoria']), 'Total informado pelo backend'), essential: Boolean(pick(item, ['essential', 'essencial'], false)) };
    }, base?.variableExpenses ?? []),
    reserves: mapRows(reserveRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `reserve-${index}`), name: asString(pick(item, ['name', 'nome']), 'Reserva'), amount: asNumber(pick(item, ['amount', 'valor'])) };
    }, base?.reserves ?? []),
    apiScenarioData: (() => {
      const detail = pick(data, ['detalhamentoCenario', 'scenarioDetails']);
      if (isRecord(detail)) {
        const value = (key: string): number => asNumber(detail[key]);
        return {
          detailKnown: true,
          fixedCurrencySensitive: asNumber(data.despesasSensibilidadeCambioFixas, base?.apiScenarioData?.fixedCurrencySensitive ?? 0),
          variableCurrencySensitive: asNumber(data.despesasSensibilidadeCambioVariaveis, base?.apiScenarioData?.variableCurrencySensitive ?? 0),
          fixedHousing: asNumber(data.despesasMoradiaFixas, base?.apiScenarioData?.fixedHousing ?? 0),
          variableHousing: asNumber(data.despesasMoradiaVariaveis, base?.apiScenarioData?.variableHousing ?? 0),
          fixedEssentialExpenses: value('despesasFixasEssenciais'),
          fixedNonEssentialExpenses: value('despesasFixasNaoEssenciais'),
          variableEssentialExpenses: value('despesasVariaveisEssenciais'),
          variableNonEssentialExpenses: value('despesasVariaveisNaoEssenciais'),
          fixedCurrencySensitiveEssential: value('cambioFixasEssenciais'),
          fixedCurrencySensitiveNonEssential: value('cambioFixasNaoEssenciais'),
          variableCurrencySensitiveEssential: value('cambioVariaveisEssenciais'),
          variableCurrencySensitiveNonEssential: value('cambioVariaveisNaoEssenciais'),
          fixedHousingEssential: value('moradiaFixasEssenciais'),
          fixedHousingNonEssential: value('moradiaFixasNaoEssenciais'),
          variableHousingEssential: value('moradiaVariaveisEssenciais'),
          variableHousingNonEssential: value('moradiaVariaveisNaoEssenciais'),
        };
      }
      if (base?.apiScenarioData) return base.apiScenarioData;
      const hasLegacyScenarioTotals = ['despesasSensibilidadeCambioFixas', 'despesasSensibilidadeCambioVariaveis', 'despesasMoradiaFixas', 'despesasMoradiaVariaveis'].some((key) => data[key] !== undefined);
      return hasLegacyScenarioTotals ? {
        detailKnown: false,
        fixedCurrencySensitive: asNumber(data.despesasSensibilidadeCambioFixas),
        variableCurrencySensitive: asNumber(data.despesasSensibilidadeCambioVariaveis),
        fixedHousing: asNumber(data.despesasMoradiaFixas),
        variableHousing: asNumber(data.despesasMoradiaVariaveis),
        fixedEssentialExpenses: 0, fixedNonEssentialExpenses: 0,
        variableEssentialExpenses: 0, variableNonEssentialExpenses: 0,
        fixedCurrencySensitiveEssential: 0, fixedCurrencySensitiveNonEssential: 0,
        variableCurrencySensitiveEssential: 0, variableCurrencySensitiveNonEssential: 0,
        fixedHousingEssential: 0, fixedHousingNonEssential: 0,
        variableHousingEssential: 0, variableHousingNonEssential: 0,
      } : undefined;
    })(),
    debts: mapRows(debtRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      const monthlyPayment = asNumber(pick(item, ['monthlyPayment', 'parcelaMensal', 'pagamentoMensal', 'valorParcela']));
      const installments = asNumber(pick(item, ['parcelasRestantes', 'installmentsRemaining']));
      const balance = pick(item, ['saldoDevedor', 'balance', 'valorTotal', 'valor']);
      return {
        id: asString(pick(item, ['id']), `debt-${index}`),
        name: asString(pick(item, ['name', 'nome', 'descricao']), 'Dívida'),
        balance: balance === undefined ? monthlyPayment * installments : asNumber(balance),
        monthlyPayment,
      };
    }, base?.debts ?? []),
  };
};

export const adaptSimulationResponse = (raw: unknown, profileId: string, policy: Policy, scenario: keyof typeof API_SCENARIO, source: DataSource = 'api'): SimulationResult => {
  const data = unwrapData(raw);
  const monthlyRows = pick(data, ['evolucaoMensal', 'monthlyResults', 'resultadosMensais', 'detalhamentoMensal', 'meses'], []);
  const months = Array.isArray(monthlyRows) ? monthlyRows.map(adaptMonthly) : [];
  const eventRows = pick(data, ['eventosConsiderados', 'events', 'eventosInesperados', 'eventos'], []);
  const events = Array.isArray(eventRows) ? eventRows.map(adaptEvent) : months.flatMap((month) => month.unexpectedEvents);
  const warningsRaw = pick(data, ['avisos', 'warnings'], []);
  const notes = Array.isArray(warningsRaw) ? warningsRaw.map(String) : [];
  const dataFallback = Boolean(pick(data, ['houveTimeoutDados', 'timeoutDados', 'fallbackAplicado'], false));
  const status: SimulationStatus = dataFallback || notes.length ? 'degraded' : 'completed';
  const durationMs = asNumber(pick(data, ['tempoProcessamentoMs', 'durationMs', 'tempoExecucaoMs']), NaN);
  const firstMonth = months[0];
  const lastMonth = months.at(-1);
  const finalBalance = pick(data, ['finalBalance', 'saldoFinal', 'saldoFinalReservas']);
  const returnedProfileId = pick(data, ['perfilId', 'profileId'], profileId);
  const survivalMonths = asNumber(pick(data, ['mesesSobrevivencia', 'survivalMonths']));
  const survivalDays = asNumber(pick(data, ['diasAdicionais', 'survivalDays']));
  const policyApplied = pick(data, ['politicaAplicada', 'policy'], policy);

  return {
    id: simulationId(data),
    profileId: String(returnedProfileId),
    policy: policyFromApi(policyApplied, policy),
    scenarioLabel: (() => {
      const returnedScenario = asString(pick(data, ['cenarioAplicado', 'scenarioLabel']));
      const mappedScenario = (Object.keys(API_SCENARIO) as (keyof typeof API_SCENARIO)[])
        .find((key) => API_SCENARIO[key] === returnedScenario);
      return mappedScenario ? SCENARIO_LABELS[mappedScenario] : returnedScenario || SCENARIO_LABELS[scenario];
    })(),
    status,
    survivalMonths,
    survivalDays,
    initialBalance: asNumber(pick(data, ['initialBalance', 'saldoInicial', 'saldoInicialReservas']), firstMonth?.startingBalance ?? 0),
    finalBalance: finalBalance === undefined ? lastMonth?.endingBalance : asNumber(finalBalance),
    exhaustionDate: asString(pick(data, ['exhaustionDate', 'dataEsgotamento', 'previsaoEsgotamento'])) || undefined,
    sustained: Boolean(lastMonth && lastMonth.endingBalance > 0 && months.length >= 600),
    monthlyResults: months,
    events,
    inflationSummary: notes.length ? notes.join(' ') : dataFallback ? 'O backend informou indisponibilidade de uma ou mais fontes de dados e aplicou valores de contingência.' : (scenario === 'currency-devaluation' ? 'Cenário hipotético: os custos sensíveis ao câmbio recebem pressão crescente; não representa uma previsão da taxa de câmbio.' : scenario === 'natural-disaster' ? 'Cenário hipotético: considera reparos emergenciais e custos temporários de moradia/deslocamento.' : undefined),
    processing: {
      durationMs,
      timeout: dataFallback,
      degraded: dataFallback || notes.length > 0,
      defaultValuesUsed: notes.filter((note) => /taxa padrão|valor padrão|fallback/i.test(note)),
      notes,
    },
    dataSource: source,
    completedAt: new Date().toISOString(),
  };
};

const sumAmounts = (items: Array<{ amount: number }>): number => items.reduce((total, item) => total + (Number.isFinite(item.amount) ? item.amount : 0), 0);

/** Monta o PerfilDTO da Fase 4 e preserva os dados auxiliares exigidos pelos cenários. */
const CURRENCY_SENSITIVITY: Record<string, number> = {
  Transporte: 1, Alimentação: 0.6, Saúde: 0.5, Pessoal: 0.5,
  Lazer: 0.4, Contas: 0.3, Outros: 0.3, Moradia: 0.1,
};

const sensitivityOf = (category: string): number => CURRENCY_SENSITIVITY[category] ?? 0.3;

export const profileToCreatePayload = (profile: FinancialProfile): Record<string, unknown> => {
  const debts = profile.debts.map((debt) => {
    if (debt.balance > 0 && debt.monthlyPayment <= 0) {
      throw new ApiError(`A dívida "${debt.name}" possui saldo, mas não tem parcela mensal. Informe uma parcela maior que zero para enviá-la à API.`, 0);
    }
    return {
      descricao: debt.name,
      valorParcela: debt.monthlyPayment,
      parcelasRestantes: debt.monthlyPayment > 0 ? Math.ceil(debt.balance / debt.monthlyPayment) : 0,
      saldoDevedor: debt.balance,
    };
  });

  const fixedIncome = sumAmounts(profile.income.filter((item) => item.fixed !== false));
  const variableIncome = sumAmounts(profile.income.filter((item) => item.fixed === false));
  const savedBreakdown = profile.apiScenarioData;
  const summarizeExpenses = (items: FinancialProfile['fixedExpenses']) => {
    const isAggregateUnknown = (item: FinancialProfile['fixedExpenses'][number]) => item.category === 'Total informado pelo backend';
    const essential = items.filter((item) => item.essential || isAggregateUnknown(item));
    const nonEssential = items.filter((item) => !item.essential && !isAggregateUnknown(item));
    const weighted = (rows: typeof items, category: 'currency' | 'housing') => sumAmounts(rows.map((item) => ({
      amount: category === 'housing'
        ? (item.category === 'Moradia' ? item.amount : 0)
        : item.amount * sensitivityOf(item.category),
    })));
    return {
      essential: sumAmounts(essential),
      nonEssential: sumAmounts(nonEssential),
      currencyEssential: weighted(essential, 'currency'),
      currencyNonEssential: weighted(nonEssential, 'currency'),
      housingEssential: weighted(essential, 'housing'),
      housingNonEssential: weighted(nonEssential, 'housing'),
    };
  };
  const fixed = summarizeExpenses(profile.fixedExpenses);
  const variable = summarizeExpenses(profile.variableExpenses);
  const allExpensesAreBackendAggregates = [...profile.fixedExpenses, ...profile.variableExpenses].length > 0
    && [...profile.fixedExpenses, ...profile.variableExpenses].every((item) => item.category === 'Total informado pelo backend');
  const useSavedDetails = Boolean(savedBreakdown?.detailKnown) && allExpensesAreBackendAggregates;
  const detail = useSavedDetails ? {
    despesasFixasEssenciais: savedBreakdown!.fixedEssentialExpenses,
    despesasFixasNaoEssenciais: savedBreakdown!.fixedNonEssentialExpenses,
    despesasVariaveisEssenciais: savedBreakdown!.variableEssentialExpenses,
    despesasVariaveisNaoEssenciais: savedBreakdown!.variableNonEssentialExpenses,
    cambioFixasEssenciais: savedBreakdown!.fixedCurrencySensitiveEssential,
    cambioFixasNaoEssenciais: savedBreakdown!.fixedCurrencySensitiveNonEssential,
    cambioVariaveisEssenciais: savedBreakdown!.variableCurrencySensitiveEssential,
    cambioVariaveisNaoEssenciais: savedBreakdown!.variableCurrencySensitiveNonEssential,
    moradiaFixasEssenciais: savedBreakdown!.fixedHousingEssential,
    moradiaFixasNaoEssenciais: savedBreakdown!.fixedHousingNonEssential,
    moradiaVariaveisEssenciais: savedBreakdown!.variableHousingEssential,
    moradiaVariaveisNaoEssenciais: savedBreakdown!.variableHousingNonEssential,
  } : {
    despesasFixasEssenciais: fixed.essential,
    despesasFixasNaoEssenciais: fixed.nonEssential,
    despesasVariaveisEssenciais: variable.essential,
    despesasVariaveisNaoEssenciais: variable.nonEssential,
    cambioFixasEssenciais: fixed.currencyEssential,
    cambioFixasNaoEssenciais: fixed.currencyNonEssential,
    cambioVariaveisEssenciais: variable.currencyEssential,
    cambioVariaveisNaoEssenciais: variable.currencyNonEssential,
    moradiaFixasEssenciais: fixed.housingEssential,
    moradiaFixasNaoEssenciais: fixed.housingNonEssential,
    moradiaVariaveisEssenciais: variable.housingEssential,
    moradiaVariaveisNaoEssenciais: variable.housingNonEssential,
  };
  const fixedCurrency = detail.cambioFixasEssenciais + detail.cambioFixasNaoEssenciais;
  const variableCurrency = detail.cambioVariaveisEssenciais + detail.cambioVariaveisNaoEssenciais;
  const fixedHousing = detail.moradiaFixasEssenciais + detail.moradiaFixasNaoEssenciais;
  const variableHousing = detail.moradiaVariaveisEssenciais + detail.moradiaVariaveisNaoEssenciais;

  return {
    nome: profile.name,
    rendaMensal: sumAmounts(profile.income),
    rendaFixaMensal: fixedIncome,
    rendaVariavelMensal: variableIncome,
    reservaTotal: sumAmounts(profile.reserves),
    despesasFixas: sumAmounts(profile.fixedExpenses),
    despesasVariaveis: sumAmounts(profile.variableExpenses),
    despesasSensibilidadeCambioFixas: fixedCurrency,
    despesasSensibilidadeCambioVariaveis: variableCurrency,
    despesasMoradiaFixas: fixedHousing,
    despesasMoradiaVariaveis: variableHousing,
    detalhamentoCenario: detail,
    dividas: debts,
  };
};

/** Converte listas de erros de validação (strings ou { campo, mensagem }) em texto curto. */
const describeErrorDetails = (raw: unknown): string => {
  if (!Array.isArray(raw)) return '';
  return raw.slice(0, 5).map((entry) => {
    if (typeof entry === 'string') return entry;
    if (!isRecord(entry)) return '';
    const field = asString(pick(entry, ['field', 'campo', 'property', 'propriedade']));
    const text = asString(pick(entry, ['message', 'mensagem', 'defaultMessage', 'erro']));
    return field ? `${field}: ${text}` : text;
  }).filter(Boolean).join('; ');
};

const request = async <T>(path: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    const bodyText = await response.text();
    let body: unknown = null;
    if (bodyText) {
      try { body = JSON.parse(bodyText); } catch { body = bodyText; }
    }
    if (!response.ok) {
      const message = isRecord(body) ? asString(pick(body, ['message', 'mensagem', 'error', 'erro']), response.statusText) : (typeof body === 'string' && body.length < 300 ? body : response.statusText);
      const details = isRecord(body) ? describeErrorDetails(pick(body, ['errors', 'erros', 'details', 'detalhes', 'campos', 'violations'])) : '';
      throw new ApiError(`${message || 'Não foi possível concluir a comunicação com o servidor.'}${details ? ` (${details})` : ''} [HTTP ${response.status}]`, response.status, body);
    }
    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw new ApiError('A comunicação com a API excedeu o tempo limite.', 0, null, true);
    throw new ApiError('Não foi possível alcançar a API. Verifique o endereço e a disponibilidade do serviço.', 0, error);
  } finally {
    window.clearTimeout(timeout);
  }
};

export class ApiProfileService {
  async create(profile: FinancialProfile): Promise<FinancialProfile> {
    const response = await request<unknown>('/perfis', { method: 'POST', body: JSON.stringify(profileToCreatePayload(profile)) });
    const responseId = apiId(unwrapData(response));
    return adaptProfileResponse(response, { ...profile, id: responseId || apiId(response) || profile.id });
  }

  async get(id: string): Promise<FinancialProfile> {
    const response = await request<unknown>(`/perfis/${encodeURIComponent(id)}`, { method: 'GET' });
    const info = describeProfileResponse(response);
    if (info.unmapped.length) console.warn('[Vault] Campos do perfil não reconhecidos pelo frontend:', info.unmapped, response);
    if (!info.hasFinancialData) {
      throw new ApiError(`A API retornou o perfil, mas não apresentou o PerfilDTO esperado (rendaMensal, reservaTotal, despesasFixas e despesasVariaveis) nem listas financeiras reconhecíveis. Campos recebidos: ${info.described.join(', ') || 'nenhum'}. Consulte o contrato da Fase 4.`, 200, response);
    }
    return adaptProfileResponse(response);
  }

  async delete(id: string): Promise<void> {
    await request<void>(`/perfis/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
}

export class ApiSimulationService {
  async run(profileId: string, policy: Policy, scenario: keyof typeof API_SCENARIO, onStatus: (status: SimulationStatus) => void = () => undefined): Promise<SimulationResult> {
    // Na Fase 4, o POST já devolve o DTO final. A mesma chave é reaproveitada
    // após falha de rede/timeout para que uma repetição manual seja idempotente.
    const pending = readPendingSimulation();
    const requestKey = pending?.profileId === profileId && pending.policy === policy && pending.scenario === scenario
      ? pending.key
      : createIdempotencyKey();
    writePendingSimulation({ profileId, policy, scenario, key: requestKey });

    onStatus('submitted');
    onStatus('processing');
    let response: unknown;
    try {
      response = await request<unknown>(`/perfis/${encodeURIComponent(profileId)}/simulacoes`, {
        method: 'POST',
        headers: { 'Idempotency-Key': requestKey },
        body: JSON.stringify({
          tipoPolitica: API_POLICY[policy],
          tipoCenario: API_SCENARIO[scenario],
          incluirEventosInesperados: scenario === 'unexpected',
        }),
      }, 45000);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 0) clearPendingSimulation();
      throw error;
    }

    const result = adaptSimulationResponse(response, profileId, policy, scenario, 'api');
    if (!result.id) {
      clearPendingSimulation();
      throw new ApiError('A API concluiu a simulação, mas não retornou o campo simulacaoId esperado pelo contrato da Fase 4.', 200, response);
    }
    if (result.profileId !== profileId) {
      clearPendingSimulation();
      throw new ApiError(`A API retornou uma simulação vinculada ao perfil ${result.profileId}, mas foi solicitado o perfil ${profileId}. O resultado não foi associado à tela.`, 200, response);
    }
    clearPendingSimulation();
    onStatus(result.status);
    return result;
  }
}
