import type { ExpenseAlert, ExpenseAlertReason, FinancialProfile } from '../types.js';
import { money, number } from './format.js';

/**
 * Limites usados para decidir quando o Vault avisa sobre despesas elevadas.
 *
 * São indicadores descritivos do frontend, calculados somente com os dados cadastrados
 * no perfil. Não fazem parte do motor de simulação e não são aconselhamento financeiro.
 * Ajuste os valores aqui para alterar a sensibilidade do aviso.
 */
export const EXPENSE_ALERT_THRESHOLDS = {
  /** Despesas + parcelas de dívidas a partir deste percentual da renda geram atenção. */
  commitmentWarningPct: 80,
  /** A partir deste percentual as saídas igualam ou superam a renda (déficit mensal). */
  commitmentCriticalPct: 100,
  /** Reservas cobrindo menos meses de despesas que isto geram atenção. */
  coverageWarningMonths: 3,
  /** Reservas cobrindo menos meses de despesas que isto geram alerta crítico. */
  coverageCriticalMonths: 1,
} as const;

const sum = (values: number[]): number => values.reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0);

/**
 * Avalia se as despesas do perfil são altas o bastante para prejudicar o usuário.
 * Retorna null quando não há motivo para aviso ou quando faltam dados para avaliar
 * (sem despesas, ou sem reservas e sem renda informadas).
 * Reservas baixas só geram aviso se a renda também estiver comprometida.
 */
export function assessExpenses(profile: FinancialProfile): ExpenseAlert | null {
  const expenses = [...profile.fixedExpenses, ...profile.variableExpenses];
  const expensesTotal = sum(expenses.map((item) => item.amount));
  const debtPayments = sum(profile.debts.map((item) => item.monthlyPayment));
  const monthlyOutflow = expensesTotal + debtPayments;
  if (monthlyOutflow <= 0) return null;

  const income = sum(profile.income.map((item) => item.amount));
  const reserves = sum(profile.reserves.map((item) => item.amount));
  const nonEssentialExpenses = sum(expenses.filter((item) => !item.essential).map((item) => item.amount));
  const commitmentPct = income > 0 ? (monthlyOutflow / income) * 100 : null;
  const coverageMonths = reserves / monthlyOutflow;

  const t = EXPENSE_ALERT_THRESHOLDS;
  const reasons: ExpenseAlertReason[] = [];
  const levels: ExpenseAlert['level'][] = [];

  if (commitmentPct !== null && commitmentPct >= t.commitmentCriticalPct) {
    levels.push('critical');
    reasons.push({
      code: 'deficit',
      title: 'Saídas iguais ou maiores que a renda',
      detail: `Despesas e parcelas de dívidas somam ${money(monthlyOutflow)} por mês, o equivalente a ${number(commitmentPct, 0)}% da renda de ${money(income)}.`,
    });
  } else if (commitmentPct !== null && commitmentPct >= t.commitmentWarningPct) {
    levels.push('warning');
    reasons.push({
      code: 'high-commitment',
      title: 'Grande parte da renda está comprometida',
      detail: `Despesas e parcelas de dívidas somam ${money(monthlyOutflow)} por mês, ou ${number(commitmentPct, 0)}% da renda de ${money(income)}.`,
    });
  }

  // Reserva baixa sozinha NÃO indica despesa alta: com renda folgada o aviso seria falso.
  // A cobertura só entra quando a renda já está comprometida ou quando não há renda informada.
  const reserveMatters = commitmentPct === null || commitmentPct >= t.commitmentWarningPct;

  if (reserveMatters && coverageMonths < t.coverageCriticalMonths) {
    levels.push('critical');
    reasons.push({
      code: 'no-reserve-coverage',
      title: 'Reservas cobrem menos de 1 mês de despesas',
      detail: reserves > 0
        ? `As reservas (${money(reserves)}) cobrem cerca de ${number(coverageMonths, 1)} mês das saídas mensais de ${money(monthlyOutflow)}.`
        : `Não há valor em reservas para cobrir as saídas mensais de ${money(monthlyOutflow)}.`,
    });
  } else if (reserveMatters && coverageMonths < t.coverageWarningMonths) {
    levels.push('warning');
    reasons.push({
      code: 'low-reserve-coverage',
      title: `Reservas cobrem menos de ${t.coverageWarningMonths} meses de despesas`,
      detail: `As reservas (${money(reserves)}) cobrem cerca de ${number(coverageMonths, 1)} meses das saídas mensais de ${money(monthlyOutflow)}.`,
    });
  }

  if (!levels.length) return null;
  const level: ExpenseAlert['level'] = levels.includes('critical') ? 'critical' : 'warning';

  const byCategory = new Map<string, number>();
  expenses.forEach((item) => byCategory.set(item.category || 'Outros', (byCategory.get(item.category || 'Outros') ?? 0) + item.amount));
  const topCategories = [...byCategory.entries()]
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([category, amount]) => ({ category, amount }));

  return {
    level,
    profileId: profile.id,
    profileName: profile.name,
    income,
    monthlyOutflow,
    nonEssentialExpenses,
    reserves,
    commitmentPct,
    coverageMonths,
    reasons,
    topCategories,
    signature: [level, reasons.map((reason) => reason.code).join('+'), Math.round(income), Math.round(monthlyOutflow), Math.round(reserves)].join('|'),
  };
}
