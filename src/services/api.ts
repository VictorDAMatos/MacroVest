import type { DataSource, FinancialProfile, MonthlyResult, Policy, SimulationResult, SimulationStatus, UnexpectedEvent } from '../types.js';
import { ApiError } from './errors.js';

type RuntimeConfig = { apiBaseUrl?: string; useMocks?: boolean; idempotencyHeader?: string };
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

const apiId = (raw: unknown): string => {
  if (!isRecord(raw)) return '';
  const value = pick(raw, ['id', 'perfilId', 'idPerfil', 'simulationId', 'idSimulacao']);
  return value === undefined || value === null ? '' : String(value);
};

const normalizeStatus = (raw: unknown, hasResult: boolean): SimulationStatus => {
  const value = String(raw ?? (hasResult ? 'completed' : 'processing')).toLowerCase();
  if (['completed', 'complete', 'concluida', 'concluído', 'concluido', 'finalizada', 'finalizado', 'success', 'sucesso'].includes(value)) return 'completed';
  if (['degraded', 'degradada', 'degradado', 'partial', 'parcial'].includes(value)) return 'degraded';
  if (['failed', 'failure', 'erro', 'falha', 'failed_processing'].includes(value)) return 'failed';
  if (['timeout', 'timed_out', 'tempo_limite'].includes(value)) return 'timeout';
  if (['submitted', 'enviada', 'recebida', 'queued', 'pending'].includes(value)) return 'submitted';
  if (['processing', 'processando', 'em_processamento', 'running'].includes(value)) return 'processing';
  return hasResult ? 'completed' : 'processing';
};

const adaptEvent = (value: unknown, index: number): UnexpectedEvent => {
  const item = isRecord(value) ? value : {};
  return {
    id: asString(pick(item, ['id', 'eventId', 'idEvento']), `event-${index + 1}`),
    description: asString(pick(item, ['description', 'descricao', 'nome']), 'Evento sem descrição'),
    impact: asNumber(pick(item, ['impact', 'impacto', 'valorImpacto'])),
    month: asNumber(pick(item, ['month', 'mes', 'periodo']), index + 1),
  };
};

const adaptMonthly = (value: unknown, index: number): MonthlyResult => {
  const item = isRecord(value) ? value : {};
  const eventRows = pick(item, ['unexpectedEvents', 'eventosInesperados', 'eventos'], []);
  const events = Array.isArray(eventRows) ? eventRows.map(adaptEvent) : [];
  return {
    month: asNumber(pick(item, ['month', 'mes', 'periodo']), index + 1),
    label: asString(pick(item, ['label', 'rotulo', 'referencia']), `Mês ${index + 1}`),
    startingBalance: asNumber(pick(item, ['startingBalance', 'saldoInicial', 'saldoInicialReservas'])),
    projectedExpenses: asNumber(pick(item, ['projectedExpenses', 'despesasProjetadas', 'despesas'])),
    inflationImpact: asNumber(pick(item, ['inflationImpact', 'impactoInflacao', 'inflacao'])),
    unexpectedEvents: events,
    endingBalance: asNumber(pick(item, ['endingBalance', 'saldoFinal', 'saldoFinalReservas'])),
  };
};

const PROFILE_ID_KEYS = ['id', 'perfilId', 'idPerfil'];
const PROFILE_FINANCIAL_KEYS = ['income', 'renda', 'fontesRenda', 'fixedExpenses', 'despesasFixas', 'variableExpenses', 'despesasVariaveis', 'reserves', 'reservas', 'debts', 'dividas'];
const PROFILE_KNOWN_KEYS = [...PROFILE_ID_KEYS, 'data', 'name', 'nome', 'identificador', 'description', 'descricao', 'createdAt', 'criadoEm', 'dataCriacao', ...PROFILE_FINANCIAL_KEYS];

/** Resume o que a API devolveu num perfil: campos recebidos (com o tipo), não reconhecidos e se há listas financeiras legíveis. */
export const describeProfileResponse = (raw: unknown): { keys: string[]; described: string[]; unmapped: string[]; hasFinancialData: boolean } => {
  const data = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};
  const keys = Object.keys(data);
  const kind = (value: unknown): string => Array.isArray(value) ? 'lista' : value === null ? 'nulo' : typeof value === 'number' ? 'número' : typeof value === 'string' ? 'texto' : typeof value === 'boolean' ? 'booleano' : 'objeto';
  return {
    keys,
    described: keys.map((key) => `${key} (${kind(data[key])})`),
    unmapped: keys.filter((key) => !PROFILE_KNOWN_KEYS.includes(key)),
    // O adaptador só sabe ler LISTAS de itens; um número (ex.: despesasFixas: 1500) viraria um perfil zerado.
    hasFinancialData: keys.some((key) => PROFILE_FINANCIAL_KEYS.includes(key) && Array.isArray(data[key])),
  };
};

export const adaptProfileResponse = (raw: unknown, fallback?: FinancialProfile): FinancialProfile => {
  const data = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};
  const base = fallback;
  const id = apiId(data) || base?.id || '';
  const incomeRows = pick(data, ['income', 'renda', 'fontesRenda'], base?.income ?? []);
  const fixedRows = pick(data, ['fixedExpenses', 'despesasFixas'], base?.fixedExpenses ?? []);
  const variableRows = pick(data, ['variableExpenses', 'despesasVariaveis'], base?.variableExpenses ?? []);
  const reserveRows = pick(data, ['reserves', 'reservas'], base?.reserves ?? []);
  const debtRows = pick(data, ['debts', 'dividas'], base?.debts ?? []);
  const mapRows = <T>(rows: unknown, mapper: (entry: unknown, index: number) => T, fallbackRows: T[]): T[] =>
    Array.isArray(rows) ? rows.map(mapper) : fallbackRows;

  return {
    id,
    name: asString(pick(data, ['name', 'nome', 'identificador']), base?.name ?? 'Perfil consultado'),
    description: asString(pick(data, ['description', 'descricao']), base?.description ?? ''),
    createdAt: asString(pick(data, ['createdAt', 'criadoEm', 'dataCriacao']), base?.createdAt ?? new Date().toISOString()),
    income: mapRows(incomeRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `income-${index}`), name: asString(pick(item, ['name', 'nome']), 'Renda'), amount: asNumber(pick(item, ['amount', 'valor'])), fixed: Boolean(pick(item, ['fixed', 'fixa', 'rendaFixa'], true)) };
    }, base?.income ?? []),
    fixedExpenses: mapRows(fixedRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `fixed-${index}`), name: asString(pick(item, ['name', 'nome']), 'Despesa fixa'), amount: asNumber(pick(item, ['amount', 'valor'])), category: asString(pick(item, ['category', 'categoria']), 'Outros'), essential: Boolean(pick(item, ['essential', 'essencial'], false)) };
    }, base?.fixedExpenses ?? []),
    variableExpenses: mapRows(variableRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `variable-${index}`), name: asString(pick(item, ['name', 'nome']), 'Despesa variável'), amount: asNumber(pick(item, ['amount', 'valor'])), category: asString(pick(item, ['category', 'categoria']), 'Outros'), essential: Boolean(pick(item, ['essential', 'essencial'], false)) };
    }, base?.variableExpenses ?? []),
    reserves: mapRows(reserveRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `reserve-${index}`), name: asString(pick(item, ['name', 'nome']), 'Reserva'), amount: asNumber(pick(item, ['amount', 'valor'])) };
    }, base?.reserves ?? []),
    debts: mapRows(debtRows, (entry, index) => {
      const item = isRecord(entry) ? entry : {};
      return { id: asString(pick(item, ['id']), `debt-${index}`), name: asString(pick(item, ['name', 'nome']), 'Dívida'), balance: asNumber(pick(item, ['balance', 'saldoDevedor', 'valorTotal', 'valor'])), monthlyPayment: asNumber(pick(item, ['monthlyPayment', 'parcelaMensal', 'pagamentoMensal'])) };
    }, base?.debts ?? []),
  };
};

export const adaptSimulationResponse = (raw: unknown, profileId: string, policy: Policy, source: DataSource = 'api'): SimulationResult => {
  const root = isRecord(raw) ? raw : {};
  const data = isRecord(root.data) ? root.data : root;
  const resultObject = isRecord(pick(data, ['result', 'resultado', 'simulationResult', 'resultadoSimulacao']))
    ? pick(data, ['result', 'resultado', 'simulationResult', 'resultadoSimulacao']) as Record<string, unknown>
    : data;
  const monthlyRows = pick(resultObject, ['monthlyResults', 'resultadosMensais', 'detalhamentoMensal', 'meses'], []);
  const months = Array.isArray(monthlyRows) ? monthlyRows.map(adaptMonthly) : [];
  const eventRows = pick(resultObject, ['events', 'eventosInesperados', 'eventos'], []);
  const events = Array.isArray(eventRows) ? eventRows.map(adaptEvent) : months.flatMap((month) => month.unexpectedEvents);
  const rawStatus = pick(data, ['status', 'estado', 'statusSimulacao', 'situacao'], pick(resultObject, ['status', 'estado']));
  const rawResultPresent = months.length > 0 || pick(resultObject, ['survivalMonths', 'mesesSobrevivencia', 'tempoSobrevivencia']) !== undefined;
  const status = normalizeStatus(rawStatus, rawResultPresent);
  const survivalRaw = pick(resultObject, ['survivalMonths', 'mesesSobrevivencia', 'tempoSobrevivencia']);
  const survivalRecord = isRecord(survivalRaw) ? survivalRaw : {};
  const survivalMonths = asNumber(isRecord(survivalRaw) ? pick(survivalRecord, ['months', 'meses']) : survivalRaw);
  const finalBalance = pick(resultObject, ['finalBalance', 'saldoFinal', 'saldoFinalReservas']);
  const processing = isRecord(pick(data, ['processing', 'processamento', 'metadadosProcessamento']))
    ? pick(data, ['processing', 'processamento', 'metadadosProcessamento']) as Record<string, unknown>
    : {};
  const defaults = pick(processing, ['defaultValuesUsed', 'valoresPadraoUtilizados', 'fontesPadrao'], []);
  const notes = pick(processing, ['notes', 'observacoes', 'avisos'], []);

  return {
    id: apiId(data) || apiId(root),
    profileId,
    policy,
    status,
    survivalMonths,
    survivalDays: asNumber(pick(resultObject, ['survivalDays', 'diasSobrevivencia', 'diasAdicionais'], isRecord(survivalRaw) ? pick(survivalRecord, ['days', 'dias'], 0) : 0)),
    initialBalance: asNumber(pick(resultObject, ['initialBalance', 'saldoInicial', 'saldoInicialReservas']), months[0]?.startingBalance ?? 0),
    finalBalance: finalBalance === undefined ? months.at(-1)?.endingBalance : asNumber(finalBalance),
    exhaustionDate: asString(pick(resultObject, ['exhaustionDate', 'dataEsgotamento', 'previsaoEsgotamento'])) || undefined,
    monthlyResults: months,
    events,
    inflationSummary: asString(pick(resultObject, ['inflationSummary', 'resumoInflacao', 'informacoesInflacao'])) || undefined,
    processing: {
      durationMs: asNumber(pick(processing, ['durationMs', 'tempoExecucaoMs', 'tempoProcessamentoMs']), NaN),
      timeout: Boolean(pick(processing, ['timeout', 'timeoutOcorrido', 'tempoLimiteExcedido'], status === 'timeout')),
      degraded: Boolean(pick(processing, ['degraded', 'dadosDegradados', 'resultadoDegradado'], status === 'degraded')),
      defaultValuesUsed: Array.isArray(defaults) ? defaults.map(String) : [],
      notes: Array.isArray(notes) ? notes.map(String) : [],
    },
    dataSource: source,
    completedAt: asString(pick(data, ['completedAt', 'concluidoEm', 'dataConclusao']), new Date().toISOString()),
  };
};

export const profileToCreatePayload = (profile: FinancialProfile): Record<string, unknown> => ({
  name: profile.name,
  description: profile.description,
  income: profile.income.map(({ name, amount }) => ({ name, amount })),
  fixedExpenses: profile.fixedExpenses.map(({ name, amount, category, essential }) => ({ name, amount, category, essential })),
  variableExpenses: profile.variableExpenses.map(({ name, amount, category, essential }) => ({ name, amount, category, essential })),
  reserves: profile.reserves.map(({ name, amount }) => ({ name, amount })),
  debts: profile.debts.map(({ name, balance, monthlyPayment }) => ({ name, balance, monthlyPayment })),
});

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
    return adaptProfileResponse(response, { ...profile, id: (isRecord(response) && isRecord(response.data) ? apiId(response.data) : '') || apiId(response) });
  }

  async get(id: string): Promise<FinancialProfile> {
    const response = await request<unknown>(`/perfis/${encodeURIComponent(id)}`, { method: 'GET' });
    const info = describeProfileResponse(response);
    if (info.unmapped.length) console.warn('[Vault] Campos do perfil não reconhecidos pelo frontend:', info.unmapped, response);
    if (!info.hasFinancialData) {
      throw new ApiError(`A API retornou o perfil, mas sem listas de renda, despesas, reservas e dívidas no formato que o frontend lê. Campos recebidos: ${info.described.join(', ') || 'nenhum'}. O contrato precisa ser alinhado com o backend; veja o console para a resposta completa.`, 200, response);
    }
    return adaptProfileResponse(response);
  }
}

export class ApiSimulationService {
  async run(profileId: string, policy: Policy, onStatus: (status: SimulationStatus) => void = () => undefined): Promise<SimulationResult> {
    const headerName = runtimeConfig.idempotencyHeader?.trim();
    const headers: Record<string, string> = {};
    if (headerName) headers[headerName] = crypto.randomUUID();

    const accepted = await request<unknown>(`/perfis/${encodeURIComponent(profileId)}/simulacoes`, {
      method: 'POST', body: JSON.stringify({ policy }), headers,
    });
    const acceptedData = isRecord(accepted) && isRecord(accepted.data) ? accepted.data : accepted;
    const simulationId = apiId(acceptedData) || apiId(accepted);
    onStatus('submitted');
    if (!simulationId) {
      throw new ApiError('A API aceitou a solicitação, mas a resposta não apresentou um identificador de simulação reconhecido. Alinhe o DTO com o backend.', 200, accepted);
    }

    const intervals = [1000, 1800, 2800, 4000];
    for (let attempt = 0; attempt < 12; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, intervals[Math.min(attempt - 1, intervals.length - 1)]));
      onStatus('processing');
      const response = await request<unknown>(`/simulacoes/${encodeURIComponent(simulationId)}`, { method: 'GET' });
      const result = adaptSimulationResponse(response, profileId, policy);
      onStatus(result.status);
      result.id = result.id || simulationId;
      if (['completed', 'degraded', 'failed', 'timeout'].includes(result.status)) return result;
    }
    return {
      id: simulationId, profileId, policy, status: 'timeout', survivalMonths: 0, survivalDays: 0,
      initialBalance: 0, monthlyResults: [], events: [],
      processing: { timeout: true, degraded: false, defaultValuesUsed: [], notes: ['O frontend atingiu o limite de consultas de acompanhamento. O servidor pode continuar processando a solicitação.'] },
      dataSource: 'api', completedAt: new Date().toISOString(),
    };
  }
}
