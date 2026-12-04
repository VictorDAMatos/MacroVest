import type { FinancialProfile, MonthlyResult, Policy, SimulationResult, SimulationStatus } from '../types.js';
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

// Os nomes do lado do servidor seguem os DTOs do vault-api (Back-end/vault-api/.../dto).
const POLICY_TO_API: Record<Policy, string> = { standard: 'PADRAO', economic: 'ECONOMICA', emergency: 'EMERGENCIA' };

const total = (rows: { amount: number }[]): number =>
  Math.round(rows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100;

// O back-end trabalha com totais; o detalhamento por item continua só no navegador.
export const profileToCreatePayload = (profile: FinancialProfile): Record<string, unknown> => ({
  nome: profile.name,
  rendaMensal: total(profile.income),
  reservaTotal: total(profile.reserves),
  despesasFixas: total(profile.fixedExpenses),
  despesasVariaveis: total(profile.variableExpenses),
  dividas: profile.debts.map(({ name, balance, monthlyPayment }) => ({
    descricao: name,
    valorParcela: monthlyPayment,
    parcelasRestantes: monthlyPayment > 0 ? Math.ceil(balance / monthlyPayment) : 0,
  })),
});

// Reconstrói um perfil a partir dos totais devolvidos por GET /perfis/{id}.
export const adaptProfileResponse = (raw: unknown): FinancialProfile => {
  const data = isRecord(raw) ? raw : {};
  const id = data.id === undefined || data.id === null ? '' : String(data.id);
  const debts = Array.isArray(data.dividas) ? data.dividas.filter(isRecord) : [];
  const expense = (key: string, name: string, essential: boolean) =>
    [{ id: `${key}-${id}`, name, amount: asNumber(data[key]), category: 'Outros', essential }];

  return {
    id,
    name: asString(data.nome, 'Perfil consultado'),
    description: '',
    createdAt: new Date().toISOString(),
    income: [{ id: `renda-${id}`, name: 'Renda total', amount: asNumber(data.rendaMensal) }],
    fixedExpenses: expense('despesasFixas', 'Despesas fixas', true),
    variableExpenses: expense('despesasVariaveis', 'Despesas variáveis', false),
    reserves: [{ id: `reserva-${id}`, name: 'Reserva total', amount: asNumber(data.reservaTotal) }],
    debts: debts.map((debt, index) => ({
      id: `divida-${id}-${index}`,
      name: asString(debt.descricao, 'Dívida'),
      balance: asNumber(debt.valorParcela) * asNumber(debt.parcelasRestantes),
      monthlyPayment: asNumber(debt.valorParcela),
    })),
  };
};

const adaptMonthly = (value: unknown): MonthlyResult => {
  const item = isRecord(value) ? value : {};
  const month = asNumber(item.mes);
  const eventImpact = asNumber(item.impactoEventos);
  // A descrição dos eventos vem dentro da observação: "Eventos aplicados: [a, b]"
  const description = asString(item.observacao).match(/^Eventos aplicados: \[(.*)\]$/)?.[1] ?? 'Evento inesperado';
  return {
    month,
    label: `Mês ${month}`,
    startingBalance: asNumber(item.saldoInicial),
    projectedExpenses: asNumber(item.gastoCalculado),
    inflationImpact: asNumber(item.impactoInflacao),
    unexpectedEvents: eventImpact > 0 ? [{ id: `evento-${month}`, description, impact: eventImpact, month }] : [],
    endingBalance: asNumber(item.saldoFinal),
  };
};

export const adaptSimulationResponse = (raw: unknown, profileId: string, policy: Policy): SimulationResult => {
  if (!isRecord(raw) || raw.simulacaoId === undefined || raw.simulacaoId === null) {
    throw new ApiError('A resposta da simulação veio em um formato inesperado.', 200, raw);
  }
  const months = Array.isArray(raw.evolucaoMensal) ? raw.evolucaoMensal.map(adaptMonthly) : [];
  const notes = Array.isArray(raw.avisos) ? raw.avisos.map(String) : [];
  const degraded = Boolean(raw.houveTimeoutDados);

  return {
    id: String(raw.simulacaoId),
    profileId,
    policy,
    status: degraded ? 'degraded' : 'completed',
    survivalMonths: asNumber(raw.mesesSobrevivencia),
    survivalDays: asNumber(raw.diasAdicionais),
    initialBalance: months[0]?.startingBalance ?? 0,
    finalBalance: months.at(-1)?.endingBalance,
    monthlyResults: months,
    events: months.flatMap((month) => month.unexpectedEvents),
    inflationSummary: notes.join(' ') || undefined,
    processing: {
      durationMs: asNumber(raw.tempoProcessamentoMs, NaN),
      timeout: false,
      degraded,
      defaultValuesUsed: [],
      notes,
    },
    dataSource: 'api',
    completedAt: new Date().toISOString(),
  };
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
      const message = isRecord(body) ? asString(pick(body, ['message', 'mensagem', 'error', 'erro']), response.statusText) : response.statusText;
      throw new ApiError(message || 'Não foi possível concluir a comunicação com o servidor.', response.status, body);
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
    const id = isRecord(response) && response.id !== undefined && response.id !== null ? String(response.id) : '';
    // Mantém o detalhamento digitado e adota o ID gerado pelo servidor.
    return { ...profile, id };
  }

  async get(id: string): Promise<FinancialProfile> {
    return adaptProfileResponse(await request<unknown>(`/perfis/${encodeURIComponent(id)}`, { method: 'GET' }));
  }
}

export class ApiSimulationService {
  // Chave de idempotência de envios sem resposta: tentar de novo reaproveita a mesma chave.
  private readonly pendingKeys = new Map<string, string>();

  async run(profileId: string, policy: Policy, onStatus: (status: SimulationStatus) => void = () => undefined): Promise<SimulationResult> {
    const operation = `${profileId}:${policy}`;
    const key = this.pendingKeys.get(operation) ?? crypto.randomUUID();
    this.pendingKeys.set(operation, key);
    onStatus('processing');

    try {
      // O vault-api calcula na própria requisição e já devolve o relatório completo.
      const response = await request<unknown>(`/perfis/${encodeURIComponent(profileId)}/simulacoes`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ tipoPolitica: POLICY_TO_API[policy], incluirEventosInesperados: true }),
      });
      this.pendingKeys.delete(operation);
      return adaptSimulationResponse(response, profileId, policy);
    } catch (error) {
      // status 0 = não houve resposta (rede/timeout): a chave é mantida. Com resposta de erro, é descartada.
      if (!(error instanceof ApiError) || error.status !== 0) this.pendingKeys.delete(operation);
      throw error;
    }
  }
}
