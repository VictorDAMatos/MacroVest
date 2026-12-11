import type { AccessibilitySettings, AppState, ExpenseAlert, ExpenseItem, FinancialProfile, Policy, Preferences, SimulationResult } from './types.js';
import { buildProfileSnapshot, createEmptyProfile, createMockSimulation, makeItemId, mockScenarios, previewScenarioInputs, profileTotals, scenarioName, type MockScenario } from './data/mock-data.js';
import { ApiProfileService, ApiSimulationService, profileToCreatePayload, USE_MOCKS, API_BASE_URL } from './services/api.js';
import { ApiError } from './services/errors.js';
import { clearAuthSession, readAuthSession, registerLocalAccount, signInLocalAccount, type AuthUser } from './services/auth.js';
import { dateTime, escapeHtml, money, number, parseMoneyInput, shortName } from './utils/format.js';
import { assessExpenses } from './utils/expense-alerts.js';
import { clearExpenseAlertAck, hasInitializedProfiles, markProfilesInitialized, readActiveProfileId, readExpenseAlertAck, writeExpenseAlertAck, readDraft, readLastSimulation, readPreferences, readProfiles, readApiProfiles, setStorageScope, writeActiveProfileId, writeDraft, writeLastSimulation, writePreferences, writeProfiles, writeApiProfiles } from './utils/storage.js';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Elemento principal da aplicação não encontrado.');

const profileApi = new ApiProfileService();
const simulationApi = new ApiSimulationService();

let authUser: AuthUser | null = readAuthSession();
setStorageScope(authUser?.id ?? 'guest');
let authView: 'login' | 'register' | 'forgot' = 'login';
let authFeedback: { message: string; type: 'success' | 'error' | 'info' } | null = null;
let recoverySubmitted = false;
let recoveryEmail = '';

function createAccountProfile(user: AuthUser): FinancialProfile {
  const profile = createEmptyProfile();
  return {
    ...profile,
    id: `account-profile-${user.id}`,
    name: user.name,
    description: 'Perfil principal associado à sua conta Vault.',
    createdAt: new Date().toISOString(),
    income: [{ ...profile.income[0], name: 'Renda principal', amount: 0 }],
  };
}

const initialProfiles = authUser ? (USE_MOCKS ? readProfiles([]) : readApiProfiles([])) : [];
if (authUser && USE_MOCKS) {
  if (initialProfiles.length === 0 && !hasInitializedProfiles()) {
    initialProfiles.push(createAccountProfile(authUser));
    writeProfiles(initialProfiles);
  } else if (!hasInitializedProfiles()) {
    markProfilesInitialized();
  }
}
const savedActiveProfileId = authUser ? readActiveProfileId() : null;
const initialActiveProfileId = initialProfiles.some((profile) => profile.id === savedActiveProfileId)
  ? savedActiveProfileId
  : initialProfiles[0]?.id ?? null;

const state: AppState = {
  page: 'dashboard',
  profiles: initialProfiles,
  activeProfileId: initialActiveProfileId,
  lastSimulation: readLastSimulation(),
  currentSimulation: readLastSimulation(),
  preferences: readPreferences(),
};
if (authUser) writeActiveProfileId(state.activeProfileId);

let draft: FinancialProfile = readDraft() ?? structuredClone(state.profiles.find((profile) => profile.id === state.activeProfileId) ?? createEmptyProfile());
let selectedPolicy: Policy = 'standard';
let selectedScenario: MockScenario = 'unemployment';
let running = false;
let runningPhase: 'sending' | 'submitted' | 'processing' = 'sending';
let mobileNavOpen = false;
let toastTimer = 0;

const iconPaths: Record<string, string> = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 3.5-6 8-6s7.2 2 8 6"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 2.9-.2-.1a1.8 1.8 0 0 0-1.9.2l-.1.1h-3.4l-.1-.2a1.8 1.8 0 0 0-1.6-1 1.8 1.8 0 0 0-1.6 1l-.1.2H5.7l-.1-.2a1.8 1.8 0 0 0-1.9-.2l-.2.1-1.7-2.9.1-.1a1.8 1.8 0 0 0 .3-1.9l-.1-.2-1.3-1.7 1.3-3 .2.1a1.8 1.8 0 0 0 1.9-.2l.1-.1.8-2.9h3.4l.1.2a1.8 1.8 0 0 0 1.6 1 1.8 1.8 0 0 0 1.6-1l.1-.2h3.4l.8 2.9.1.1a1.8 1.8 0 0 0 1.9.2l.2-.1 1.3 3-1.3 1.7z" transform="translate(2 0) scale(.83)"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.7 1.2c-.9 1.4-2.3 1.4-2.3 3.3M12 17h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 8h18M16 14h2"/>',
  chart: '<path d="M4 19V5m0 14h17M8 15l3-4 3 2 5-7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  'arrow-up': '<path d="m6 14 6-6 6 6"/>',
  'arrow-down': '<path d="m6 10 6 6 6-6"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m3 0-.9 14H5.9L5 6m4 4v6m6-6v6"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5m0 3h.01"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6m-6 4h6"/>',
  external: '<path d="M14 4h6v6m0-6-9 9"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};

const icon = (name: string, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] ?? iconPaths.grid}</svg>`;

const pageMeta = {
  dashboard: ['Visão geral', 'Uma leitura clara da sua capacidade de atravessar imprevistos.'],
  profile: ['Perfil financeiro', 'Organize as informações que alimentam suas simulações.'],
  simulation: ['Simulações', 'Explore cenários sem confundir demonstração com previsão real.'],
  result: ['Resultado da simulação', 'Entenda a trajetória das reservas e as premissas utilizadas.'],
  settings: ['Preferências', 'Ajuste a experiência visual e os recursos de acessibilidade.'],
  help: ['Central de ajuda', 'Conceitos e orientações para interpretar o Vault.'],
} as const;

const activeProfile = (): FinancialProfile | null => state.profiles.find((profile) => profile.id === state.activeProfileId) ?? null;
const selectedResult = (): SimulationResult | null => state.currentSimulation ?? state.lastSimulation;

function toast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
  const region = document.querySelector<HTMLDivElement>('#toast-region');
  if (!region) return;
  region.innerHTML = `<div class="toast toast-${type}" role="${type === 'error' ? 'alert' : 'status'}">${icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'help')}<span>${escapeHtml(message)}</span><button class="icon-button toast-close" aria-label="Fechar aviso" data-action="dismiss-toast">${icon('close')}</button></div>`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { region.innerHTML = ''; }, Math.min(16000, Math.max(4300, message.length * 75)));
}

function resolvedTheme(): 'light' | 'dark' {
  if (state.preferences.theme === 'system') return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return state.preferences.theme;
}

function applyPreferences(): void {
  const rootElement = document.documentElement;
  rootElement.dataset.theme = resolvedTheme();
  rootElement.dataset.contrast = state.preferences.accessibility.highContrast ? 'high' : 'normal';
  rootElement.dataset.motion = state.preferences.accessibility.reduceMotion ? 'reduced' : 'normal';
  rootElement.dataset.fontScale = state.preferences.accessibility.fontScale;
  writePreferences(state.preferences);
}

function navItem(page: AppState['page'], label: string, iconName: string): string {
  return `<button class="nav-link ${state.page === page ? 'active' : ''}" data-action="navigate" data-page="${page}" ${state.page === page ? 'aria-current="page"' : ''}>${icon(iconName)}<span>${label}</span>${page === 'result' && state.lastSimulation ? '<span class="nav-dot" aria-label="Resultado disponível"></span>' : ''}</button>`;
}

function shell(content: string): string {
  const profile = activeProfile();
  const [title, subtitle] = pageMeta[state.page];
  return `
    <div class="app-shell">
      <aside class="sidebar ${mobileNavOpen ? 'mobile-open' : ''}" id="sidebar" aria-label="Navegação principal">
        <div class="brand-lockup"><div class="brand-mark"><span></span><span></span><span></span></div><div><div class="brand-name">vault<span>.</span></div><div class="brand-caption">FINANCIAL RESILIENCE</div></div><button class="icon-button sidebar-close" data-action="close-mobile-nav" aria-label="Fechar menu">${icon('close')}</button></div>
        <div class="workspace-label">ESPAÇO DE TRABALHO</div>
        <nav class="primary-nav">
          ${navItem('dashboard', 'Visão geral', 'grid')}
          ${navItem('profile', 'Perfil financeiro', 'user')}
          ${navItem('simulation', 'Simulações', 'activity')}
        </nav>
        <div class="sidebar-divider"></div>
        <div class="workspace-label">PREFERÊNCIAS</div>
        <nav class="primary-nav">
          ${navItem('settings', 'Configurações', 'settings')}
          ${navItem('help', 'Ajuda e conceitos', 'help')}
        </nav>
        <div class="sidebar-bottom">
          <div class="mode-card"><div class="mode-card-icon">${icon('shield')}</div><div><strong>${USE_MOCKS ? 'Ambiente demonstrativo' : 'Conectado à API'}</strong><span>${USE_MOCKS ? 'Dados fictícios e locais' : escapeHtml(API_BASE_URL)}</span></div><span class="mode-indicator ${USE_MOCKS ? 'demo' : 'api'}"></span></div>
          <div class="sidebar-profile"><div class="avatar">${profile ? escapeHtml(shortName(profile.name).slice(0, 1).toUpperCase()) : 'V'}</div><div class="sidebar-profile-copy"><strong>${profile ? escapeHtml(shortName(profile.name)) : 'Nenhum perfil'}</strong><span>${profile ? `${state.profiles.length} perfil(is) disponível(is)` : 'Comece criando um perfil'}</span></div><button class="icon-button" data-action="navigate" data-page="profile" aria-label="Abrir perfil">${icon('chevron')}</button></div>
        </div>
      </aside>
      <div class="sidebar-scrim ${mobileNavOpen ? 'visible' : ''}" data-action="close-mobile-nav"></div>
      <div class="main-column">
        <header class="topbar">
          <button class="icon-button mobile-menu" data-action="open-mobile-nav" aria-label="Abrir menu">☰</button>
          <div class="breadcrumb"><span>Vault</span><span class="breadcrumb-separator">/</span><strong>${title}</strong></div>
          <div class="topbar-actions">
            <span class="environment-pill"><span class="environment-dot"></span>${USE_MOCKS ? 'DEMO' : 'API'}</span>
            <button class="icon-button theme-quick" data-action="cycle-theme" aria-label="Alternar tema" title="Tema: ${state.preferences.theme}">${icon(resolvedTheme() === 'dark' ? 'moon' : 'sun')}</button>
            <button class="avatar top-avatar" data-action="navigate" data-page="settings" aria-label="Abrir preferências">${escapeHtml((authUser?.name ?? 'V').slice(0, 1).toUpperCase())}</button><button class="icon-button signout-button" data-action="logout" aria-label="Sair da conta" title="Sair">${icon('logout')}</button>
          </div>
        </header>
        <main id="main-content" class="main-content" tabindex="-1">
          <div class="page-heading"><div><div class="eyebrow">PAINEL DE CONTROLE</div><h1>${title}</h1><p>${subtitle}</p></div>${state.page === 'dashboard' ? `<button class="button button-primary" data-action="navigate" data-page="simulation">${icon('activity')} Nova simulação ${icon('arrow')}</button>` : ''}</div>
          ${content}
        </main>
        <footer class="app-footer"><span>Vault <span class="footer-dot">•</span> Ferramenta de simulação financeira</span><span>Os resultados são projeções, não garantias.</span></footer>
      </div>
      <div id="toast-region" class="toast-region" aria-live="polite" aria-atomic="true"></div>
    </div>`;
}

const countNumber = (value: number): string => `<b data-countup="${value}" data-countup-format="int">${value}</b>`;

function metricCard(title: string, value: string, note: string, iconName: string, accent: string, rawAmount?: number): string {
  const shownValue = rawAmount === undefined ? value : `<span data-countup="${rawAmount}" data-countup-format="money">${value}</span>`;
  return `<article class="metric-card"><div class="metric-top"><span>${title}</span><span class="metric-icon ${accent}">${icon(iconName)}</span></div><div class="metric-value">${shownValue}</div><div class="metric-note">${note}</div></article>`;
}

function emptyPanel(title: string, copy: string, actionText: string, page: string): string {
  return `<div class="empty-state"><div class="empty-icon">${icon('chart')}</div><h3>${title}</h3><p>${copy}</p><button class="button button-secondary" data-action="navigate" data-page="${page}">${actionText} ${icon('arrow')}</button></div>`;
}

function lineChart(result: SimulationResult): string {
  const rows = result.monthlyResults;
  if (!rows.length) return emptyPanel('Ainda não há uma série mensal', 'Quando a API retornar os períodos da simulação, a evolução será apresentada aqui.', 'Voltar às simulações', 'simulation');
  const values = [result.initialBalance, ...rows.map((item) => item.endingBalance)];
  const max = Math.max(...values, 1) * 1.12;
  const width = 760, height = 240, left = 54, right = 18, top = 16, bottom = 42;
  const chartWidth = width - left - right, chartHeight = height - top - bottom;
  const points = values.map((value, index) => ({
    x: left + (values.length === 1 ? 0 : index * chartWidth / (values.length - 1)),
    y: top + chartHeight - (value / max) * chartHeight,
    value,
  }));
  const line = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
  const area = `${line} L ${points.at(-1)?.x ?? left} ${top + chartHeight} L ${left} ${top + chartHeight} Z`;
  const axisLabel = (value: number): string => value >= 10000 ? `${number(value / 1000, 0)}k` : value >= 1000 ? `${number(value / 1000, 1)}k` : number(value, 0);
  const grid = [0, 1, 2, 3].map((index) => {
    const y = top + index * chartHeight / 3;
    const value = max * (1 - index / 3);
    return `<g class="chart-grid"><line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/><text x="${left - 10}" y="${y + 4}" text-anchor="end">${axisLabel(value)}</text></g>`;
  }).join('');
  const tickStep = Math.max(2, Math.ceil(points.length / 12));
  const ticks = points.map((point, index) => index === 0 || index === points.length - 1 || index % tickStep === 0
    ? `<text class="chart-x-label" x="${point.x}" y="${height - 12}" text-anchor="middle">${index === 0 ? 'Início' : `M${index}`}</text>` : '').join('');
  const dotStep = Math.max(1, Math.ceil(points.length / 24));
  let dotOrder = 0;
  const dots = points.map((point, index) => index % dotStep !== 0 && index !== points.length - 1 ? '' : `<circle class="chart-point" style="--i:${dotOrder++}" cx="${point.x}" cy="${point.y}" r="4"><title>${index === 0 ? 'Saldo inicial' : `Mês ${index}`}: ${money(point.value)}</title></circle>`).join('');
  return `<div class="chart-wrap"><svg class="line-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolução do saldo das reservas. Saldo inicial ${money(result.initialBalance)} e ${rows.length} períodos apresentados."><defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--teal)" stop-opacity=".24"/><stop offset="100%" stop-color="var(--teal)" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#chart-fill)" class="chart-area"/><path d="${line}" class="chart-line" pathLength="1"/>${dots}${ticks}</svg><div class="chart-legend"><span><i class="legend-line"></i> Saldo projetado</span><span class="chart-source">${result.dataSource === 'mock' ? 'Série demonstrativa' : 'Dados retornados pela API'}</span></div></div><div class="visually-hidden"><table><caption>Valores de evolução do saldo</caption><thead><tr><th>Período</th><th>Saldo final</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${row.label}</td><td>${money(row.endingBalance)}</td></tr>`).join('')}</tbody></table></div>`;
}

function expenseComposition(profile: FinancialProfile): string {
  const items = [...profile.fixedExpenses, ...profile.variableExpenses];
  if (!items.length) return '<p class="muted-copy">Cadastre despesas para visualizar a composição.</p>';
  const groups = new Map<string, number>();
  items.forEach((item) => groups.set(item.category, (groups.get(item.category) ?? 0) + item.amount));
  const total = [...groups.values()].reduce((sum, amount) => sum + amount, 0) || 1;
  const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  return `<div class="category-list">${rows.slice(0, 5).map(([category, amount], index) => `<div class="category-row"><div class="category-label"><span class="category-dot dot-${index % 5}"></span><span>${escapeHtml(category)}</span><strong>${money(amount)}</strong></div><div class="bar-track"><span class="bar-fill bar-${index % 5}" style="width:${Math.min(100, amount / total * 100)}%"></span></div></div>`).join('')}</div>`;
}

function dashboardPage(): string {
  const profile = activeProfile();
  if (!profile) {
    return `<section class="surface welcome-panel"><div class="welcome-copy"><span class="eyebrow">COMECE POR AQUI</span><h2>Uma reserva pode contar muitas histórias. Vamos descobrir a sua?</h2><p>Cadastre um perfil financeiro para organizar renda, despesas, reservas e dívidas. Depois, explore cenários de sobrevivência financeira.</p><button class="button button-primary" data-action="navigate" data-page="profile">Criar perfil financeiro ${icon('arrow')}</button></div><div class="welcome-art"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="vault-orb">${icon('shield')}</div><span class="orbit-label label-one">RESILIÊNCIA</span><span class="orbit-label label-two">PLANEJAMENTO</span></div></section>
    <div class="notice notice-info">${icon('help')}<div><strong>Sem dados cadastrados ainda</strong><span>Os resultados só serão exibidos após o cadastro e a execução de uma simulação.</span></div></div>`;
  }
  const totals = profileTotals(profile);
  const result = selectedResult();
  const hasResult = result && result.profileId === profile.id;
  const profileSetupError = validateProfile(profile);
  const expenseAlert = profileSetupError ? null : assessExpenses(profile);
  return `
    <section class="welcome-strip"><div><div class="eyebrow">PERFIL ATIVO</div><h2>${escapeHtml(profile.name)}</h2><p>${escapeHtml(profile.description || 'Cenário financeiro selecionado para análise.')}</p></div><button class="button button-quiet" data-action="navigate" data-page="profile">Ver perfil ${icon('arrow')}</button></section>
    ${profileSetupError ? `<div class="notice notice-info account-profile-note">${icon('info')}<div><strong>Seu perfil foi criado com os dados da conta</strong><span>Agora complete as informações financeiras para habilitar simulações. O Vault não preenche renda, despesas ou reservas por conta própria.</span><button class="text-button" data-action="navigate" data-page="profile">Completar perfil financeiro ${icon('arrow')}</button></div></div>` : ''}
    ${expenseAlert ? `<div class="notice ${expenseAlert.level === 'critical' ? 'notice-danger' : 'notice-warning'}">${icon('alert')}<div><strong>${expenseAlert.level === 'critical' ? 'Alerta crítico' : 'Atenção'}: despesas elevadas neste perfil</strong><span>${expenseAlert.reasons.map((reason) => escapeHtml(reason.title)).join(' · ')}.</span><button class="text-button" data-action="show-expense-alert">Ver detalhes ${icon('arrow')}</button></div></div>` : ''}
    <section class="metrics-grid">
      ${metricCard('Renda mensal', money(totals.income), 'Fontes de renda cadastradas', 'wallet', 'teal', totals.income)}
      ${metricCard('Despesas mensais', money(totals.expenses), `${profile.fixedExpenses.length + profile.variableExpenses.length} itens registrados`, 'activity', 'amber', totals.expenses)}
      ${metricCard('Reservas financeiras', money(totals.reserves), `${profile.reserves.length} fonte(s) de reserva`, 'shield', 'green', totals.reserves)}
      ${metricCard('Dívidas', money(totals.debts), `Compromissos mensais: ${money(totals.debtPayments)}`, 'file', 'rose', totals.debts)}
    </section>
    <section class="dashboard-grid">
      <article class="surface chart-panel"><div class="panel-heading"><div><span class="eyebrow">PROJEÇÃO FINANCEIRA</span><h3>Evolução das reservas</h3><p>${hasResult ? `Resultado de ${policyLabel(result.policy).toLowerCase()}` : 'Acompanhe a trajetória do saldo após executar uma simulação.'}</p></div>${hasResult ? `<span class="status-pill ${result.status}">${statusLabel(result.status)}</span>` : ''}</div>${hasResult ? lineChart(result) : emptyPanel('Sua próxima decisão começa com uma simulação', 'Execute um cenário para visualizar como as reservas podem evoluir ao longo dos meses.', 'Configurar simulação', 'simulation')}</article>
      <article class="surface survival-panel"><div class="panel-heading"><div><span class="eyebrow">TEMPO DE SOBREVIVÊNCIA</span><h3>Fôlego financeiro</h3></div>${icon('clock', 'panel-heading-icon')}</div>${hasResult ? `<div class="survival-number"><span data-countup="${result.survivalMonths}" data-countup-format="int">${result.survivalMonths}</span>${result.sustained ? '+' : ''}<small>meses</small></div><div class="survival-days">${result.sustained ? 'sem esgotamento das reservas no período projetado' : `e ${result.survivalDays} dias estimados`}</div><div class="survival-rule"></div><div class="survival-meta"><span>Política utilizada</span><strong>${policyLabel(result.policy)}</strong></div><div class="survival-meta"><span>Saldo inicial</span><strong>${money(result.initialBalance)}</strong></div><button class="button button-secondary button-full" data-action="navigate" data-page="result">Ver análise completa ${icon('arrow')}</button>` : `<div class="survival-placeholder"><div class="placeholder-ring">${icon('clock')}</div><strong>O resultado aparecerá aqui</strong><p>O tempo de sobrevivência será calculado pelo motor de simulação.</p><button class="button button-primary button-full" data-action="navigate" data-page="simulation">Iniciar simulação ${icon('arrow')}</button></div>`}</article>
    </section>
    <section class="bottom-grid"><article class="surface breakdown-panel"><div class="panel-heading"><div><span class="eyebrow">ORGANIZAÇÃO DOS GASTOS</span><h3>Composição das despesas</h3></div><button class="text-button" data-action="navigate" data-page="profile">Ver perfil ${icon('arrow')}</button></div>${expenseComposition(profile)}</article><article class="surface profile-health"><div class="panel-heading"><div><span class="eyebrow">RESUMO DO PERFIL</span><h3>Visão rápida</h3></div><span class="health-indicator ${profileSetupError ? 'health-pending' : ''}">${icon(profileSetupError ? 'alert' : 'check')} ${profileSetupError ? 'Em configuração' : 'Estruturado'}</span></div><div class="health-row"><span>Despesas / renda</span><strong>${totals.income ? number((totals.expenses + totals.debtPayments) / totals.income * 100, 1) : '0,0'}%</strong></div><div class="health-row"><span>Relação reservas / despesas</span><strong>${totals.expenses ? number(totals.reserves / totals.expenses, 1) : '0,0'} meses</strong></div><div class="health-row"><span>Última simulação</span><strong>${hasResult ? dateTime(result.completedAt) : 'Ainda não realizada'}</strong></div><p class="fine-print">Indicadores descritivos baseados nos dados cadastrados; não representam avaliação de crédito ou recomendação financeira.</p></article></section>
    ${USE_MOCKS ? '<div class="notice notice-demo"> <span class="demo-tag">DEMO</span><div><strong>Você está visualizando dados fictícios</strong><span>Os valores e resultados desta sessão servem apenas para demonstrar a interface.</span></div></div>' : ''}`;
}

function policyLabel(policy: Policy): string {
  return ({ standard: 'Padrão', economic: 'Econômica', emergency: 'Emergência' })[policy];
}

function policyDescription(policy: Policy): string {
  return ({
    standard: 'Estratégia de referência do simulador para avaliar a continuidade do padrão de consumo.',
    economic: 'Estratégia voltada a uma postura mais contida de consumo.',
    emergency: 'Estratégia de maior restrição para um contexto de emergência financeira.',
  })[policy];
}

function statusLabel(status: SimulationResult['status']): string {
  return ({ submitted: 'Enviada', processing: 'Em processamento', completed: 'Concluída', degraded: 'Dados degradados', failed: 'Falha', timeout: 'Tempo limite' })[status];
}

function listEditor(kind: 'income' | 'fixedExpenses' | 'variableExpenses' | 'reserves' | 'debts'): string {
  const rows = draft[kind] as (FinancialProfile['income'][number] | ExpenseItem | FinancialProfile['reserves'][number] | FinancialProfile['debts'][number])[];
  const title = ({ income: 'Fontes de renda', fixedExpenses: 'Despesas fixas', variableExpenses: 'Despesas variáveis', reserves: 'Reservas financeiras', debts: 'Dívidas' })[kind];
  const descriptions = ({ income: 'Informe as entradas mensais deste perfil. Marque “Renda fixa” para salários e rendas que seriam perdidas em caso de desemprego.', fixedExpenses: 'Compromissos recorrentes que tendem a se repetir todos os meses.', variableExpenses: 'Gastos estimados que podem variar de um mês para outro.', reserves: 'Valores disponíveis que podem compor o fôlego financeiro.', debts: 'Compromissos financeiros que devem ser considerados na simulação.' })[kind];
  const rowsHtml = rows.map((raw) => {
    const item = raw as unknown as Record<string, unknown>;
    const id = escapeHtml(item.id);
    return `<div class="item-row" data-item-id="${id}">
      <label class="field"><span class="visually-hidden">Nome</span><input class="input" data-list-name value="${escapeHtml(item.name)}" placeholder="Nome do item" required /></label>
      <label class="field amount-field"><span class="visually-hidden">Valor em reais</span><div class="money-input"><span>R$</span><input class="input" data-list-amount type="number" min="0" step="0.01" value="${Number(item.amount ?? item.balance ?? 0)}" required /></div></label>
      ${kind === 'income' ? `<label class="essential-check"><input type="checkbox" data-list-fixed ${item.fixed !== false ? 'checked' : ''}/><span>Renda fixa</span></label>` : ''}
      ${kind === 'fixedExpenses' || kind === 'variableExpenses' ? `<label class="field category-field"><span class="visually-hidden">Categoria</span><select class="input" data-list-category><option ${item.category === 'Moradia' ? 'selected' : ''}>Moradia</option><option ${item.category === 'Contas' ? 'selected' : ''}>Contas</option><option ${item.category === 'Alimentação' ? 'selected' : ''}>Alimentação</option><option ${item.category === 'Transporte' ? 'selected' : ''}>Transporte</option><option ${item.category === 'Saúde' ? 'selected' : ''}>Saúde</option><option ${item.category === 'Lazer' ? 'selected' : ''}>Lazer</option><option ${item.category === 'Pessoal' ? 'selected' : ''}>Pessoal</option><option ${item.category === 'Outros' ? 'selected' : ''}>Outros</option></select></label><label class="essential-check"><input type="checkbox" data-list-essential ${item.essential ? 'checked' : ''}/><span>Essencial</span></label>` : ''}
      ${kind === 'debts' ? `<label class="field payment-field"><span class="visually-hidden">Parcela mensal em reais</span><div class="money-input"><span>Parc.</span><input class="input" data-list-payment type="number" min="0" step="0.01" value="${Number(item.monthlyPayment ?? 0)}" /></div></label>` : ''}
      <button type="button" class="icon-button remove-row" data-action="remove-row" data-list="${kind}" data-id="${id}" aria-label="Remover ${escapeHtml(item.name)}">${icon('close')}</button>
    </div>`;
  }).join('');
  return `<section class="form-section"><div class="form-section-heading"><div><h3>${title}</h3><p>${descriptions}</p></div><button type="button" class="button button-small button-quiet" data-action="add-row" data-list="${kind}">${icon('plus')} Adicionar</button></div><div class="editor-list" data-items="${kind}">${rowsHtml || `<div class="list-empty">Nenhum item cadastrado. Use “Adicionar” para incluir o primeiro.</div>`}</div></section>`;
}

function profilePage(): string {
  const profile = activeProfile();
  const totals = profile ? profileTotals(profile) : null;
  const editingExisting = state.profiles.some((item) => item.id === draft.id);
  const apiLookup = !USE_MOCKS ? `<form class="api-lookup" data-form="lookup-profile"><label class="field"><span>Consultar perfil pela API</span><input class="input" name="profileId" placeholder="Informe o ID retornado pelo servidor" required /></label><button class="button button-secondary" type="submit">Consultar ${icon('arrow')}</button></form>` : '';
  return `<section class="profile-layout">
    <aside class="surface profile-aside"><div class="panel-heading"><div><span class="eyebrow">PERFIS DISPONÍVEIS</span><h3>Seus cenários</h3></div><span class="count-badge">${state.profiles.length}</span></div><div class="profile-list">${state.profiles.length ? state.profiles.map((item, index) => `<div class="profile-list-row"><button class="profile-list-item ${item.id === state.activeProfileId ? 'selected' : ''}" data-action="select-profile" data-id="${escapeHtml(item.id)}" aria-pressed="${item.id === state.activeProfileId}"><span class="profile-list-avatar">${escapeHtml(shortName(item.name).slice(0, 1).toUpperCase())}</span><span><strong>${escapeHtml(item.name)}</strong><small>${money(profileTotals(item).reserves)} em reservas</small>${!USE_MOCKS ? `<small class="profile-id-label">ID da API: ${escapeHtml(item.id)}</small>` : ''}</span>${item.id === state.activeProfileId ? icon('check') : ''}</button><div class="profile-list-actions"><button type="button" class="icon-button profile-order-button" data-action="move-profile" data-direction="up" data-id="${escapeHtml(item.id)}" aria-label="Mover ${escapeHtml(item.name)} para cima" title="Mover para cima" ${index === 0 || running ? 'disabled' : ''}>${icon('arrow-up')}</button><button type="button" class="icon-button profile-order-button" data-action="move-profile" data-direction="down" data-id="${escapeHtml(item.id)}" aria-label="Mover ${escapeHtml(item.name)} para baixo" title="Mover para baixo" ${index === state.profiles.length - 1 || running ? 'disabled' : ''}>${icon('arrow-down')}</button><button type="button" class="icon-button profile-delete-button" data-action="delete-profile" data-id="${escapeHtml(item.id)}" aria-label="Excluir perfil ${escapeHtml(item.name)}" title="${USE_MOCKS ? 'Excluir perfil' : 'Excluir perfil do servidor'}" ${running ? 'disabled' : ''}>${icon('trash')}</button></div></div>`).join('') : '<div class="list-empty">Nenhum perfil carregado nesta sessão.</div>'}</div><button class="button button-secondary button-full" data-action="new-draft">${icon('plus')} Novo perfil</button>${apiLookup}<div class="profile-aside-note">${icon('help')}<span>${USE_MOCKS ? 'Reordene os perfis com as setas. A exclusão remove o perfil e o resultado associado neste navegador.' : 'A ordem é salva neste navegador. A exclusão remove o perfil do servidor e também as simulações associadas.'}</span></div></aside>
    <div class="profile-editor-column"><form id="profile-form" class="surface profile-editor" novalidate><div class="editor-title-row"><div><span class="eyebrow">DADOS FINANCEIROS</span><h2>${draft.id === `account-profile-${authUser?.id}` ? `Perfil principal: ${escapeHtml(draft.name)}` : draft.name ? `Rascunho: ${escapeHtml(draft.name)}` : 'Novo perfil financeiro'}</h2><p>Complete os dados financeiros vinculados à sua conta.</p>${!USE_MOCKS && profile && profile.id === draft.id ? `<div class="profile-api-identifier"><span>ID do perfil no servidor</span><code>${escapeHtml(profile.id)}</code><span>Use este número no campo “Consultar perfil pela API”. A porta 8080 é somente o endereço da API.</span></div>` : ''}</div><span class="draft-badge">${icon('file')} ${draft.id === `account-profile-${authUser?.id}` ? 'Perfil da conta' : editingExisting ? 'Perfil salvo' : 'Rascunho local'}</span></div>
      <div class="notice notice-info account-profile-note">${icon('user')}<div><strong>Conta Vault: ${escapeHtml(authUser?.name ?? '')}</strong><span>${escapeHtml(authUser?.email ?? '')} · O perfil principal utiliza o nome informado durante a criação da conta. Complete abaixo sua renda, despesas, reservas e dívidas.</span></div></div>
      <section class="form-section"><div class="form-section-heading"><div><h3>Informações gerais</h3><p>Identifique este cenário financeiro. O perfil principal começa com o nome cadastrado na conta.</p></div></div><div class="form-grid"><label class="field field-span-2"><span>Nome do perfil <b>*</b></span><input class="input" name="profileName" value="${escapeHtml(draft.name)}" maxlength="70" placeholder="Ex.: Cenário familiar atual" required /></label><label class="field field-span-2"><span>Descrição</span><textarea class="input textarea" name="profileDescription" maxlength="220" placeholder="Breve identificação do cenário financeiro">${escapeHtml(draft.description)}</textarea></label></div></section>
      ${listEditor('income')}${listEditor('fixedExpenses')}${listEditor('variableExpenses')}${listEditor('reserves')}${listEditor('debts')}
      <div class="editor-footer"><span class="form-hint">* Campos obrigatórios. Valores não podem ser negativos.</span><div class="editor-actions"><button type="button" class="button button-quiet" data-action="save-draft">Salvar rascunho</button><button type="submit" class="button button-primary">${USE_MOCKS ? (editingExisting ? 'Salvar alterações' : 'Cadastrar perfil') : 'Enviar para a API'} ${icon('arrow')}</button></div></div>
    </form>${profile ? `<section class="surface profile-summary-strip"><div><span class="eyebrow">PERFIL SELECIONADO</span><strong>${escapeHtml(profile.name)}</strong></div><div><span>Renda</span><strong>${money(totals!.income)}</strong></div><div><span>Despesas</span><strong>${money(totals!.expenses)}</strong></div><div><span>Reservas</span><strong>${money(totals!.reserves)}</strong></div><div><span>Dívidas</span><strong>${money(totals!.debts)}</strong></div></section>` : ''}</div>
  </section>
  <div class="notice notice-info">${icon('shield')}<div><strong>Sobre a edição de perfis</strong><span>${USE_MOCKS ? 'No modo demonstrativo, salvar alterações atualiza o perfil local existente. Novos cenários são adicionados separadamente.' : 'O contrato atual documenta apenas POST /perfis e GET /perfis/{id}. Na API, alterações ficam como rascunho local; o envio cadastra um novo perfil, pois ainda não existe uma operação de atualização documentada.'}</span></div></div>`;
}

/** Mostra o efeito da política e do cenário selecionados, antes da execução. */
function scenarioPreviewMarkup(): string {
  const profile = activeProfile();
  if (!profile) return '';
  if (!USE_MOCKS) {
    const selected = mockScenarios.find((scenario) => scenario.value === selectedScenario);
    const apiEffects: Record<MockScenario, string[]> = {
      unemployment: ['Desconsidera a renda fixa mensal; mantém somente rendas variáveis cadastradas.', 'Despesas e dívidas continuam sendo debitadas das reservas.'],
      base: ['Mantém as rendas fixa e variável.', 'Mantém despesas, parcelas e inflação, sem eventos extraordinários.'],
      'low-reserve': ['Considera somente 25% das reservas cadastradas.', 'Mantém a renda e as despesas regulares.'],
      'high-commitment': ['Aumenta despesas e parcelas de dívidas em 35%.', 'Mantém as rendas cadastradas.'],
      unexpected: ['Consulta o catálogo de eventos do vault-dados.', 'Aplica os eventos sorteados nos meses retornados pela fonte de dados.'],
      'inflation-unavailable': ['Simula indisponibilidade da fonte de inflação.', 'Aplica a taxa padrão de 0,40% ao mês e identifica o resultado como degradado.'],
      'currency-devaluation': ['Aplica pressão cambial crescente sobre despesas sensíveis ao câmbio cadastradas.', 'A renda nominal permanece sem reajuste cambial.'],
      'natural-disaster': ['Aplica reparos emergenciais no terceiro mês, equivalentes a duas saídas mensais.', 'Aplica custos temporários de moradia e deslocamento entre os meses 4 e 6.'],
    };
    const { inputs, policyNote } = previewScenarioInputs(profile, selectedPolicy, selectedScenario);
    return `<span class="eyebrow">CENÁRIO ENVIADO AO BACKEND</span><h3>${escapeHtml(selected?.label ?? scenarioName(selectedScenario))}</h3>
      <p class="muted-copy">${escapeHtml(selected?.description ?? '')}</p>
      <div class="summary-line"><span>Renda considerada</span><strong>${money(inputs.incomeConsidered)}</strong></div>
      ${inputs.incomeIgnored > 0 ? `<div class="summary-line"><span>Renda desconsiderada</span><strong>${money(inputs.incomeIgnored)}</strong></div>` : ''}
      <div class="summary-line"><span>Despesas após política</span><strong>${money(inputs.expenses)}</strong></div>
      <div class="summary-line"><span>Parcelas de dívidas</span><strong>${money(inputs.debtPayments)}</strong></div>
      <div class="summary-line"><span>Reservas consideradas</span><strong>${money(inputs.reserves)}</strong></div>
      <ul class="effects-list">${apiEffects[selectedScenario].map((effect) => `<li>${escapeHtml(effect)}</li>`).join('')}<li>${escapeHtml(policyNote)}</li></ul>
      <div class="summary-footnote">${icon('info')}<span>Valores iniciais antes de inflação e eventos. O backend executa o cálculo final e devolve os dados reais de cada mês.</span></div>`;
  }
  const { inputs, effects, policyNote } = previewScenarioInputs(profile, selectedPolicy, selectedScenario);
  return `<span class="eyebrow">CENÁRIO SELECIONADO</span><h3>${escapeHtml(scenarioName(selectedScenario))}</h3>
    <div class="summary-line"><span>Renda considerada</span><strong>${money(inputs.incomeConsidered)}</strong></div>
    ${inputs.incomeIgnored > 0 ? `<div class="summary-line"><span>Renda desconsiderada</span><strong>${money(inputs.incomeIgnored)}</strong></div>` : ''}
    <div class="summary-line"><span>Despesas mensais</span><strong>${money(inputs.expenses)}</strong></div>
    <div class="summary-line"><span>Parcelas de dívidas</span><strong>${money(inputs.debtPayments)}</strong></div>
    <div class="summary-line"><span>Reservas iniciais</span><strong>${money(inputs.reserves)}</strong></div>
    <ul class="effects-list">${effects.map((effect) => `<li>${escapeHtml(effect)}</li>`).join('')}<li>${escapeHtml(policyNote)}</li></ul>
    <div class="summary-footnote">${icon('info')}<span>Valores do primeiro mês, antes de inflação e eventos. Regras demonstrativas, não do backend.</span></div>`;
}

function refreshScenarioPreview(): void {
  const container = document.querySelector<HTMLElement>('#scenario-preview');
  if (container) container.innerHTML = scenarioPreviewMarkup();
}

function simulationPage(): string {
  const profile = activeProfile();
  const totals = profile ? profileTotals(profile) : null;
  const profileSetupError = profile ? validateProfile(profile) : null;
  const policyCards: Policy[] = ['standard', 'economic', 'emergency'];
  return `<section class="simulation-layout">
    <div class="simulation-main">
      <article class="surface simulation-config"><div class="step-heading"><span class="step-number">01</span><div><h2>Escolha o perfil financeiro</h2><p>Selecione explicitamente qual cenário será usado nesta execução.</p></div></div>
        ${state.profiles.length ? `<label class="field simulation-profile-picker"><span>Perfil que será simulado</span><select class="input" id="simulation-profile-select" aria-describedby="simulation-profile-help">${state.profiles.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === state.activeProfileId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select><small id="simulation-profile-help" class="field-help">A simulação será vinculada somente ao perfil selecionado acima, independentemente da posição dele na lista.</small></label>` : ''}
        ${profile ? `<div class="selected-profile-card"><div class="selected-profile-icon">${icon('user')}</div><div><strong>${escapeHtml(profile.name)}</strong><span>${money(totals!.reserves)} em reservas <i>•</i> ${money(totals!.expenses)} em despesas mensais</span></div><button class="text-button" data-action="navigate" data-page="profile">Editar dados</button></div>${profileSetupError ? `<div class="notice notice-info">${icon('info')}<div><strong>Perfil ainda incompleto</strong><span>${escapeHtml(profileSetupError)} Complete os dados antes de executar uma simulação.</span><button class="text-button" data-action="navigate" data-page="profile">Completar perfil financeiro ${icon('arrow')}</button></div></div>` : ''}` : `<div class="notice notice-warning">${icon('alert')}<div><strong>Nenhum perfil disponível</strong><span>Cadastre ou consulte um perfil antes de iniciar uma simulação.</span><button class="text-button" data-action="navigate" data-page="profile">Abrir perfil financeiro ${icon('arrow')}</button></div></div>`}
      </article>
      <article class="surface simulation-config"><div class="step-heading"><span class="step-number">02</span><div><h2>Defina a política de consumo</h2><p>Escolha a estratégia que será enviada ao motor de simulação.</p></div></div><div class="policy-grid">${policyCards.map((policy, index) => `<label class="policy-card"><input type="radio" name="policy" value="${policy}" ${policy === selectedPolicy ? 'checked' : ''}/><span class="policy-check">${icon('check')}</span><span class="policy-icon">${icon(index === 0 ? 'activity' : index === 1 ? 'wallet' : 'shield')}</span><strong>${policyLabel(policy)}</strong><small>${policyDescription(policy)}</small><span class="policy-foot">${index === 0 ? 'Referência' : index === 1 ? 'Contenção' : 'Restrição'}</span></label>`).join('')}</div></article>
      <article class="surface simulation-config"><div class="step-heading"><span class="step-number">03</span><div><h2>Escolha a situação simulada</h2><p>${USE_MOCKS ? 'Alterne entre cenários demonstrativos para comparar os efeitos.' : 'Selecione o cenário que será processado pelo motor financeiro do backend.'}</p></div></div><div class="scenario-grid">${mockScenarios.map((scenario) => `<label class="scenario-option"><input type="radio" name="scenario" value="${scenario.value}" ${scenario.value === selectedScenario ? 'checked' : ''}/><span><strong>${scenario.label}</strong><small>${scenario.description}</small></span></label>`).join('')}</div></article>
      <div class="simulation-actions"><p>${icon('shield')} A simulação usa apenas os dados do perfil selecionado.</p><button class="button button-primary button-large" data-action="run-simulation" ${!profile || Boolean(profileSetupError) || running ? 'disabled' : ''}>${running ? '<span class="spinner"></span> ' + (runningPhase === 'sending' ? 'Enviando solicitação...' : runningPhase === 'submitted' ? 'Solicitação recebida...' : 'Aguardando resultado...') : `${icon('activity')} Iniciar simulação ${icon('arrow')}`}</button></div>
    </div>
    <aside class="simulation-aside"><article class="surface simulation-summary"><span class="eyebrow">RESUMO DA EXECUÇÃO</span><h3>O que será considerado</h3>${profile ? `<div class="summary-line"><span>Renda mensal</span><strong>${money(totals!.income)}</strong></div><div class="summary-line"><span>Despesas mensais</span><strong>${money(totals!.expenses)}</strong></div><div class="summary-line"><span>Reservas</span><strong>${money(totals!.reserves)}</strong></div><div class="summary-line"><span>Dívidas</span><strong>${money(totals!.debts)}</strong></div><div class="summary-total"><span>Saldo reservado considerado</span><strong>${money(totals!.reserves)}</strong></div>` : '<p class="muted-copy">Selecione um perfil para montar o resumo.</p>'}<div class="summary-footnote">${icon('info')}<span>As regras de cálculo e os efeitos quantitativos de cada política são definidos pelo backend.</span></div></article>${profile ? `<article class="surface simulation-summary" id="scenario-preview" aria-live="polite">${scenarioPreviewMarkup()}</article>` : ''}<article class="surface info-card"><div class="info-card-icon">${icon('clock')}</div><div><strong>${USE_MOCKS ? 'Processamento demonstrativo' : 'Processamento no backend'}</strong><p>${USE_MOCKS ? 'O Vault demonstra as etapas sem representar um percentual real do motor.' : 'A API processa a solicitação e devolve o relatório completo na resposta do POST. Não é utilizado percentual fictício de progresso.'}</p></div></article></aside>
  </section>${running ? `<div class="processing-overlay${runningPhase === 'sending' ? ' is-entering' : ''}" role="status" aria-live="assertive"><div class="processing-card"><span class="processing-orbit"></span><div class="eyebrow">VAULT ENGINE · ${runningPhase === 'sending' ? 'ENVIO' : runningPhase === 'submitted' ? 'SOLICITAÇÃO RECEBIDA' : 'PROCESSAMENTO'}</div><h2>${runningPhase === 'sending' ? 'Enviando sua solicitação' : runningPhase === 'submitted' ? 'Simulação enviada' : 'Simulação em processamento'}</h2><p>${runningPhase === 'sending' ? 'O Vault está encaminhando os dados do perfil selecionado.' : USE_MOCKS ? 'A demonstração está avançando sem estimar um percentual de conclusão.' : 'O backend está calculando e retornará o relatório completo nesta resposta. Não estimamos um percentual de conclusão.'}</p><ol class="process-steps" aria-label="Etapas do processamento">${[['Envio', 'sending'], ['Recebida', 'submitted'], ['Processando', 'processing']].map(([label], index) => { const current = ['sending', 'submitted', 'processing'].indexOf(runningPhase); const stepState = index < current ? 'done' : index === current ? 'active' : 'pending'; return `<li class="${stepState}"${stepState === 'active' ? ' aria-current="step"' : ''}>${label}<span class="visually-hidden"> (${stepState === 'done' ? 'concluída' : stepState === 'active' ? 'em andamento' : 'pendente'})</span></li>`; }).join('')}</ol><div class="indeterminate-track"><span></span></div><small>Não feche esta página enquanto o acompanhamento estiver em andamento.</small></div></div>` : ''}`;
}

function resultPage(): string {
  const result = selectedResult();
  if (!result) return `<section class="surface result-empty">${emptyPanel('Nenhuma simulação encontrada', 'Configure uma simulação para visualizar o resultado e o detalhamento mensal.', 'Configurar simulação', 'simulation')}</section>`;
  const failed = result.status === 'failed' || result.status === 'timeout';
  const profile = state.profiles.find((item) => item.id === result.profileId);
  const statusClass = result.status === 'completed' ? 'success' : result.status === 'degraded' ? 'warning' : 'danger';
  const months = result.monthlyResults;
  const hasCashflow = months.some((month) => month.income !== undefined);
  const snapshot = result.profileSnapshot;
  const currentSnapshot = profile ? buildProfileSnapshot(profile) : null;
  const profileChangedSince = Boolean(snapshot && currentSnapshot && (['income', 'expenses', 'essentialExpenses', 'debtPayments', 'reserves', 'debts'] as const).some((key) => Math.abs(snapshot[key] - currentSnapshot[key]) > 0.005));
  return `<section class="result-summary-grid">
    <article class="surface result-hero"><div class="result-hero-top"><span class="eyebrow">TEMPO ESTIMADO DE SOBREVIVÊNCIA</span><span class="status-pill ${result.status}">${statusLabel(result.status)}</span></div>${failed ? `<div class="result-error-state">${icon('alert')}<div><strong>${result.status === 'timeout' ? 'O tempo limite de acompanhamento foi atingido' : 'A simulação não foi concluída'}</strong><p>${result.processing.notes.map(escapeHtml).join(' ') || 'A API não forneceu um resultado final.'}</p></div></div>` : `<div class="result-duration">${result.sustained ? `${countNumber(result.survivalMonths)}<i>+</i><span>meses</span>` : `${countNumber(result.survivalMonths)}<span>meses</span><i>+</i>${countNumber(result.survivalDays)}<span>dias</span>`}</div><p class="result-context">Tempo estimado considerando a política <strong>${policyLabel(result.policy)}</strong>${profile ? ` no perfil <strong>${escapeHtml(profile.name)}</strong>` : ''}.${result.finalBalance !== undefined && result.finalBalance > 0 ? ' As reservas ainda não se esgotaram ao final do período projetado.' : ''}</p>`}<div class="result-hero-bottom"><div><span>Saldo inicial</span><strong>${money(result.initialBalance)}</strong></div><div><span>Saldo final</span><strong>${result.finalBalance === undefined ? 'Não informado' : money(result.finalBalance)}</strong></div><div><span>Execução</span><strong>${result.processing.durationMs === undefined || !Number.isFinite(result.processing.durationMs) ? 'Não informado' : `${number(result.processing.durationMs)} ms`}</strong></div></div></article>
    <article class="surface result-side-card"><span class="eyebrow">POLÍTICA APLICADA</span><div class="result-side-icon">${icon('shield')}</div><h3>${policyLabel(result.policy)}</h3><p>${policyDescription(result.policy)}</p><div class="result-side-divider"></div>${result.scenarioLabel ? `<div class="result-side-meta"><span>Cenário</span><strong>${escapeHtml(result.scenarioLabel)}</strong></div>` : ''}<div class="result-side-meta"><span>Data da consulta</span><strong>${dateTime(result.completedAt)}</strong></div><div class="result-side-meta"><span>Identificador</span><strong class="id-value">${escapeHtml(result.id)}</strong></div><span class="source-label ${result.dataSource}">${result.dataSource === 'mock' ? 'Resultado demonstrativo' : 'Resultado da API'}</span></article>
  </section>
  ${result.status === 'degraded' || result.processing.degraded || result.processing.defaultValuesUsed.length ? `<div class="notice notice-warning">${icon('alert')}<div><strong>Resultado com dados degradados</strong><span>${result.processing.defaultValuesUsed.length ? `Valores padrão utilizados: ${result.processing.defaultValuesUsed.map(escapeHtml).join(', ')}. ` : ''}${escapeHtml(result.inflationSummary || 'Parte dos dados não estava disponível durante o processamento.')}</span></div></div>` : ''}
  <section class="surface result-chart-panel"><div class="panel-heading"><div><span class="eyebrow">TRAJETÓRIA DAS RESERVAS</span><h3>Evolução do saldo mês a mês</h3><p>Valores apresentados conforme a resposta recebida do simulador.</p></div><span class="chart-unit">BRL · R$</span></div>${months.length ? lineChart(result) : emptyPanel('O backend não retornou a série mensal', 'O resultado pode existir sem o detalhamento dos períodos. Consulte o contrato de resposta da simulação.', 'Voltar ao dashboard', 'dashboard')}</section>
  <section class="result-detail-grid"><article class="surface monthly-panel"><div class="panel-heading"><div><span class="eyebrow">DETALHAMENTO</span><h3>Resumo por período</h3><p>Consulte a composição de cada mês retornado.</p></div></div>${months.length ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Período</th><th>Saldo inicial</th>${hasCashflow ? '<th>Renda</th>' : ''}<th>Despesas</th>${hasCashflow ? '<th>Dívidas</th>' : ''}<th>Inflação</th><th>Eventos</th><th>Saldo final</th></tr></thead><tbody>${months.map((month) => `<tr><td><strong>${escapeHtml(month.label)}</strong>${month.observation ? `<small class="period-observation">${escapeHtml(month.observation)}</small>` : ''}</td><td>${money(month.startingBalance)}</td>${hasCashflow ? `<td>${money(month.income ?? 0)}</td>` : ''}<td>${money(month.projectedExpenses)}</td>${hasCashflow ? `<td>${money(month.debtPayments ?? 0)}</td>` : ''}<td>${money(month.inflationImpact)}</td><td>${month.unexpectedEvents.length ? month.unexpectedEvents.map((event) => money(event.impact)).join('<br>') : '—'}</td><td><strong class="${month.endingBalance <= 0 ? 'text-danger' : ''}">${money(month.endingBalance)}</strong></td></tr>`).join('')}</tbody></table></div>` : '<div class="table-empty">Não foram disponibilizados períodos detalhados para esta execução.</div>'}</article>
    <aside class="surface events-panel"><div class="panel-heading"><div><span class="eyebrow">IMPREVISTOS</span><h3>Eventos considerados</h3></div><span class="count-badge">${result.events.length}</span></div>${result.events.length ? `<div class="event-list">${result.events.map((event) => `<div class="event-item"><span class="event-icon">${icon('alert')}</span><div><strong>${escapeHtml(event.description)}</strong><span>Mês ${number(event.month)} · impacto de ${money(event.impact)}</span></div></div>`).join('')}</div>` : '<p class="muted-copy">Nenhum evento inesperado foi informado para esta simulação.</p>'}<div class="event-note">Os eventos exibidos são apenas aqueles retornados pela fonte de dados.</div></aside></section>
  ${snapshot ? `<section class="surface processing-panel"><div class="panel-heading"><div><span class="eyebrow">DADOS DE ENTRADA</span><h3>Perfil considerado: ${escapeHtml(snapshot.name)}</h3><p>Valores do perfil no momento em que a simulação foi solicitada.</p></div></div><strong class="facts-title">Cadastrado no perfil</strong><div class="processing-facts"><div><span>Reservas</span><strong>${money(snapshot.reserves)}</strong></div><div><span>Despesas mensais (essenciais)</span><strong>${money(snapshot.expenses)} (${money(snapshot.essentialExpenses)})</strong></div><div><span>Parcelas mensais de dívidas</span><strong>${money(snapshot.debtPayments)}</strong></div><div><span>Renda cadastrada${snapshot.fixedIncome !== undefined ? ' (fixa)' : ''}</span><strong>${money(snapshot.income)}${snapshot.fixedIncome !== undefined ? ` (${money(snapshot.fixedIncome)})` : ''}</strong></div></div>${snapshot.effective ? `<strong class="facts-title">Considerado neste cenário${result.scenarioLabel ? `: ${escapeHtml(result.scenarioLabel)}` : ''} (valores do primeiro mês)</strong><div class="processing-facts"><div><span>Renda considerada</span><strong>${money(snapshot.effective.incomeConsidered)}</strong></div><div><span>Renda desconsiderada</span><strong>${money(snapshot.effective.incomeIgnored)}</strong></div><div><span>Despesas + parcelas de dívidas</span><strong>${money(snapshot.effective.expenses)} + ${money(snapshot.effective.debtPayments)}</strong></div><div><span>Reservas iniciais</span><strong>${money(snapshot.effective.reserves)}</strong></div></div>` : ''}${profileChangedSince ? `<div class="notice notice-warning">${icon('alert')}<div><strong>O perfil foi alterado depois desta simulação</strong><span>Os valores acima são os usados na época. Execute uma nova simulação para refletir os dados atuais do perfil.</span></div></div>` : ''}<p class="fine-print">ID do perfil: <span class="id-value">${escapeHtml(result.profileId)}</span></p></section>` : ''}
  <section class="surface processing-panel"><div class="panel-heading"><div><span class="eyebrow">TRANSPARÊNCIA</span><h3>Informações do processamento</h3><p>Condições técnicas que ajudam a interpretar o resultado.</p></div></div><div class="processing-facts"><div><span>Tempo de execução</span><strong>${result.processing.durationMs === undefined || !Number.isFinite(result.processing.durationMs) ? 'Não informado' : `${number(result.processing.durationMs)} ms`}</strong></div><div><span>Fallback/timeout de dados</span><strong>${result.processing.timeout ? 'Sim' : 'Não'}</strong></div><div><span>Dados degradados</span><strong>${result.processing.degraded ? 'Sim' : 'Não'}</strong></div><div><span>Valores padrão</span><strong>${result.processing.defaultValuesUsed.length ? result.processing.defaultValuesUsed.length : 'Nenhum informado'}</strong></div></div>${result.processing.notes.length ? `<div class="processing-notes"><strong>Observações</strong>${result.processing.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join('')}</div>` : ''}${result.inflationSummary ? `<div class="processing-inflation"><strong>Premissas e avisos da projeção</strong><p>${escapeHtml(result.inflationSummary)}</p></div>` : ''}</section>
  <div class="result-actions"><button class="button button-quiet" data-action="navigate" data-page="dashboard">Voltar ao dashboard</button><button class="button button-primary" data-action="navigate" data-page="simulation">Executar outra simulação ${icon('arrow')}</button></div>
  <div class="notice notice-info">${icon('info')}<div><strong>Importante</strong><span>Este resultado é uma projeção baseada nos dados e nas premissas utilizadas pelo simulador. Não representa garantia de sobrevivência financeira nem aconselhamento financeiro.</span></div></div>`;
}

function settingsPage(): string {
  const prefs = state.preferences;
  const a = prefs.accessibility;
  return `<section class="settings-layout">
    <article class="surface settings-section"><div class="settings-section-title"><div class="settings-icon">${icon('sun')}</div><div><h2>Aparência</h2><p>Escolha a apresentação que funciona melhor no seu ambiente.</p></div></div><div class="setting-row"><div><strong>Tema da interface</strong><span>A mudança é aplicada imediatamente e permanece salva neste navegador.</span></div><div class="theme-options">${(['light', 'dark', 'system'] as const).map((theme) => `<button class="theme-option ${prefs.theme === theme ? 'selected' : ''}" data-action="set-theme" data-value="${theme}" aria-pressed="${prefs.theme === theme}">${icon(theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'monitor')}<span>${theme === 'light' ? 'Claro' : theme === 'dark' ? 'Escuro' : 'Automático'}</span></button>`).join('')}</div></div></article>
    <article class="surface settings-section"><div class="settings-section-title"><div class="settings-icon">${icon('user')}</div><div><h2>Leitura e contraste</h2><p>Personalize a legibilidade sem perder conteúdo ou funcionalidades.</p></div></div><div class="setting-row"><div><strong>Tamanho do texto</strong><span>Amplie a tipografia em todas as áreas da aplicação.</span></div><div class="font-options">${(['normal', 'large', 'larger', 'largest'] as const).map((scale) => `<button class="font-option ${a.fontScale === scale ? 'selected' : ''}" data-action="set-font" data-value="${scale}" aria-pressed="${a.fontScale === scale}">${scale === 'normal' ? 'Padrão' : scale === 'large' ? 'Grande' : scale === 'larger' ? 'Muito grande' : 'Extra grande'}</button>`).join('')}</div></div><div class="setting-row"><div><strong>Alto contraste</strong><span>Reforça a distinção entre textos, fundos, bordas e indicadores.</span></div><label class="switch"><input type="checkbox" data-setting="highContrast" ${a.highContrast ? 'checked' : ''}/><span class="switch-track"></span><span class="visually-hidden">Ativar alto contraste</span></label></div></article>
    <article class="surface settings-section"><div class="settings-section-title"><div class="settings-icon">${icon('activity')}</div><div><h2>Movimento e interação</h2><p>Reduza animações não essenciais e preserve a navegação por teclado.</p></div></div><div class="setting-row"><div><strong>Reduzir animações</strong><span>Desativa transições e movimentos decorativos. A preferência do sistema também é respeitada.</span></div><label class="switch"><input type="checkbox" data-setting="reduceMotion" ${a.reduceMotion ? 'checked' : ''}/><span class="switch-track"></span><span class="visually-hidden">Reduzir animações</span></label></div><div class="keyboard-hint">${icon('help')} <span><strong>Dica:</strong> use Tab para navegar, Enter ou Espaço para ativar controles e Escape para fechar elementos sobrepostos.</span></div></article>
    <article class="surface settings-section"><div class="settings-section-title"><div class="settings-icon">${icon('shield')}</div><div><h2>Ambiente de dados</h2><p>O modo de integração é definido por variável de ambiente no projeto.</p></div></div><div class="environment-details"><div><span>Modo atual</span><strong>${USE_MOCKS ? 'Mock / demonstração' : 'API REST'}</strong></div><div><span>Base URL</span><strong>${USE_MOCKS ? 'Não utilizada' : escapeHtml(API_BASE_URL)}</strong></div><div><span>Persistência local</span><strong>Preferências, rascunhos e dados mock</strong></div></div><p class="settings-footnote">Para alternar o modo, ajuste VITE_USE_MOCKS no arquivo .env e reinicie o servidor de desenvolvimento. Não coloque credenciais ou segredos no frontend.</p></article>
  </section><div class="notice notice-info">${icon('info')}<div><strong>Preferências salvas automaticamente</strong><span>As configurações de aparência e acessibilidade são armazenadas localmente neste navegador.</span></div></div>`;
}

function helpPage(): string {
  const entries = [
    ['O que é tempo de sobrevivência financeira?', 'É a estimativa de quanto tempo as reservas cadastradas conseguiriam sustentar as despesas consideradas pelo cenário. O valor depende das premissas e das regras do motor de simulação.'],
    ['O que são políticas de consumo?', 'São estratégias de consumo selecionáveis antes da execução: padrão, econômica e emergência. As regras numéricas e diferenças entre elas são definidas pelo backend.'],
    ['Como interpretar o resultado degradado?', 'Significa que parte dos dados esperados não estava disponível ou que o serviço utilizou valores padrão. Consulte os avisos e os metadados de processamento antes de interpretar a projeção.'],
    ['Por que há dados demonstrativos?', 'No modo Mock, o Vault utiliza perfis e resultados fictícios para permitir testar a interface antes da disponibilidade do backend. Esses valores não devem ser tratados como previsões reais.'],
    ['O que é inflação projetada?', 'É a premissa utilizada pelo simulador para representar possíveis alterações de preços ao longo do período. A origem, o valor e a disponibilidade dessa informação devem ser apresentados conforme o retorno do backend.'],
    ['Por que o Vault mostrou um aviso de despesas elevadas?', 'O aviso aparece quando, nos dados do perfil, as despesas e parcelas de dívidas comprometem 80% ou mais da renda (crítico a partir de 100%) ou quando as reservas cobrem menos de 3 meses de despesas (crítico abaixo de 1 mês). É um indicador descritivo baseado apenas no que foi cadastrado; não é avaliação de crédito nem aconselhamento. Depois de fechado, o pop-up só reaparece se os valores do perfil mudarem, mas o aviso continua visível na visão geral.'],
    ['O que cada cenário demonstrativo considera?', 'No Desemprego, a renda marcada como “Renda fixa” (salário) é desconsiderada e as rendas não fixas continuam. Nos demais cenários toda a renda continua e o cenário altera só o que lhe diz respeito: reservas (Reserva reduzida), despesas e parcelas (Alto comprometimento), um gasto único (Evento inesperado), inflação padrão sinalizada (Inflação indisponível), itens sensíveis ao câmbio por categoria (Desvalorização) ou reparos e moradia temporária (Desastre natural). Dívidas com saldo informado deixam de ser pagas ao quitar. Antes de executar, a tela mostra os valores considerados.'],
    ['Posso editar, reordenar ou excluir um perfil salvo?', 'No modo Mock, é possível editar, reordenar com as setas e excluir perfis. A exclusão pede confirmação e também remove o último resultado associado ao perfil. No modo API, o contrato ainda não define endpoints de atualização, exclusão ou ordenação persistente; por isso, essas operações não são enviadas ao servidor.'],
  ];
  return `<section class="help-layout"><article class="surface help-intro"><div class="help-intro-icon">${icon('help')}</div><div><span class="eyebrow">GUIA DO VAULT</span><h2>Planejar começa por entender.</h2><p>Consulte as explicações para interpretar cenários, políticas e informações de processamento.</p></div></article><article class="surface faq-panel"><div class="panel-heading"><div><span class="eyebrow">PERGUNTAS FREQUENTES</span><h3>Conceitos e utilização</h3></div></div>${entries.map(([question, answer], index) => `<details class="faq-item" ${index === 0 ? 'open' : ''}><summary>${escapeHtml(question)}${icon('chevron')}</summary><p>${escapeHtml(answer)}</p></details>`).join('')}</article><article class="surface disclaimer-panel"><div class="disclaimer-icon">${icon('shield')}</div><div><strong>Uso responsável</strong><p>O Vault é uma ferramenta de simulação. Os resultados são projeções condicionadas aos dados fornecidos e às premissas disponíveis. Não são garantia de resultado, recomendação de investimento ou aconselhamento financeiro.</p></div></article></section>`;
}

function authScreen(): string {
  const unavailable = !USE_MOCKS;
  const themeIcon = resolvedTheme() === 'dark' ? 'moon' : 'sun';
  const modeTitle = authView === 'login' ? 'Boas-vindas de volta' : authView === 'register' ? 'Crie seu espaço' : 'Recuperar acesso';
  const modeDescription = authView === 'login'
    ? 'Entre para acompanhar seus cenários e sua preparação financeira.'
    : authView === 'register'
      ? 'Configure sua conta demonstrativa para começar a explorar o Vault.'
      : 'Informe o e-mail associado à sua conta para conhecer o fluxo de recuperação.';
  const feedback = authFeedback ? `<div class="auth-feedback auth-feedback-${authFeedback.type}" role="status">${icon(authFeedback.type === 'error' ? 'alert' : authFeedback.type === 'success' ? 'check' : 'help')}<span>${escapeHtml(authFeedback.message)}</span></div>` : '';
  const unavailableNotice = unavailable ? `<div class="auth-feedback auth-feedback-info" role="status">${icon('alert')}<span>A autenticação ainda não possui endpoints definidos no contrato do backend. Ative <code>VITE_USE_MOCKS=true</code> para testar login e cadastro locais.</span></div>` : '';
  let form = '';
  if (authView === 'login') {
    form = `<form id="login-form" class="auth-form" novalidate>
      <label class="auth-field"><span>E-mail</span><span class="auth-input-wrap">${icon('mail')}<input type="email" name="email" placeholder="voce@exemplo.com" autocomplete="email" required ${unavailable ? 'disabled' : ''}/></span></label>
      <label class="auth-field"><span>Senha</span><span class="auth-input-wrap">${icon('lock')}<input type="password" name="password" placeholder="Digite sua senha" autocomplete="current-password" required minlength="8" ${unavailable ? 'disabled' : ''}/></span></label>
      <div class="auth-form-options"><label class="auth-check"><input type="checkbox" name="remember" checked/><span>Manter conectado</span></label><button type="button" class="auth-text-button" data-action="auth-view" data-view="forgot">Esqueci minha senha</button></div>
      <button class="button button-primary auth-submit" type="submit" ${unavailable ? 'disabled' : ''}>Entrar no Vault ${icon('arrow')}</button>
    </form>
    <p class="auth-switch">Ainda não tem uma conta? <button data-action="auth-view" data-view="register">Criar conta</button></p>`;
  } else if (authView === 'register') {
    form = `<form id="register-form" class="auth-form" novalidate>
      <label class="auth-field"><span>Nome completo</span><span class="auth-input-wrap">${icon('user')}<input type="text" name="name" placeholder="Como podemos chamar você?" autocomplete="name" required minlength="2" ${unavailable ? 'disabled' : ''}/></span></label>
      <label class="auth-field"><span>E-mail</span><span class="auth-input-wrap">${icon('mail')}<input type="email" name="email" placeholder="voce@exemplo.com" autocomplete="email" required ${unavailable ? 'disabled' : ''}/></span></label>
      <label class="auth-field"><span>Senha</span><span class="auth-input-wrap">${icon('lock')}<input type="password" name="password" placeholder="Crie uma senha com 8 caracteres ou mais" autocomplete="new-password" required minlength="8" ${unavailable ? 'disabled' : ''}/></span><small>Use pelo menos 8 caracteres.</small></label>
      <label class="auth-field"><span>Confirmar senha</span><span class="auth-input-wrap">${icon('lock')}<input type="password" name="confirmPassword" placeholder="Digite a senha novamente" autocomplete="new-password" required minlength="8" ${unavailable ? 'disabled' : ''}/></span></label>
      <label class="auth-check auth-terms"><input type="checkbox" name="acceptDemo" required ${unavailable ? 'disabled' : ''}/><span>Entendo que esta é uma conta demonstrativa, armazenada somente neste navegador.</span></label>
      <button class="button button-primary auth-submit" type="submit" ${unavailable ? 'disabled' : ''}>Criar minha conta ${icon('arrow')}</button>
    </form>
    <p class="auth-switch">Já possui uma conta? <button data-action="auth-view" data-view="login">Voltar ao login</button></p>`;
  } else {
    form = recoverySubmitted
      ? `<div class="auth-recovery-result"><div class="auth-recovery-icon">${icon('mail')}</div><h3>Solicitação registrada</h3><p>O fluxo demonstrativo foi concluído para <strong>${escapeHtml(recoveryEmail)}</strong>. Nenhum e-mail foi enviado e nenhuma senha foi alterada.</p><button type="button" class="button button-primary auth-submit" data-action="auth-view" data-view="login">Voltar ao login</button></div>`
      : `<form id="forgot-form" class="auth-form" novalidate>
        <label class="auth-field"><span>E-mail cadastrado</span><span class="auth-input-wrap">${icon('mail')}<input type="email" name="email" placeholder="voce@exemplo.com" autocomplete="email" required ${unavailable ? 'disabled' : ''}/></span></label>
        <div class="auth-inline-note">${icon('info')}<span>No modo demonstrativo, o Vault não envia mensagens. A recuperação real dependerá de um serviço de autenticação e envio de e-mail no backend.</span></div>
        <button class="button button-primary auth-submit" type="submit" ${unavailable ? 'disabled' : ''}>Continuar ${icon('arrow')}</button>
      </form>
      <p class="auth-switch">Lembrou sua senha? <button data-action="auth-view" data-view="login">Voltar ao login</button></p>`;
  }
  return `<main class="auth-screen"><section class="auth-showcase"><div class="auth-showcase-inner"><div class="brand-lockup auth-brand"><div class="brand-mark"><span></span><span></span><span></span></div><div><div class="brand-name">vault<span>.</span></div><div class="brand-caption">FINANCIAL RESILIENCE</div></div></div><div class="auth-showcase-copy"><span class="auth-kicker">PREPARE-SE PARA O IMPREVISÍVEL</span><h1>Seu futuro financeiro merece um plano.</h1><p>Explore cenários, entenda seus limites e descubra por quanto tempo suas reservas podem sustentar sua rotina.</p><div class="auth-feature-list"><div>${icon('shield')}<span><strong>Visão de resiliência</strong><small>Entenda o fôlego das suas reservas.</small></span></div><div>${icon('activity')}<span><strong>Cenários que desafiam</strong><small>Teste diferentes condições econômicas.</small></span></div><div>${icon('chart')}<span><strong>Decisões mais claras</strong><small>Transforme dados em perspectiva.</small></span></div></div></div><div class="auth-showcase-orbit"><div class="auth-orbit auth-orbit-a"></div><div class="auth-orbit auth-orbit-b"></div><div class="auth-core">${icon('shield')}</div><span class="auth-orbit-label auth-label-a">RESILIÊNCIA</span><span class="auth-orbit-label auth-label-b">PLANEJAMENTO</span></div><div class="auth-showcase-foot"><span>Vault · Simulação de sobrevivência financeira</span><span>01 / 03</span></div></div></section><section class="auth-panel"><div class="auth-panel-top"><span class="auth-demo-chip"><i></i>${USE_MOCKS ? 'AMBIENTE DEMONSTRATIVO' : 'MODO API'}</span><button class="icon-button auth-theme-button" data-action="cycle-theme" aria-label="Alternar tema" title="Alternar tema">${icon(themeIcon)}</button></div><div class="auth-card"><div class="auth-card-heading"><span class="eyebrow">${authView === 'login' ? 'ACESSO À SUA CONTA' : authView === 'register' ? 'NOVO POR AQUI?' : 'ACESSO À CONTA'}</span><h2>${modeTitle}</h2><p>${modeDescription}</p></div>${unavailableNotice}${feedback}${form}<div class="auth-security-note">${icon('lock')}<span>Seus dados demonstrativos permanecem neste navegador. Não use senhas bancárias ou reutilizadas.</span></div></div><footer class="auth-footer"><span>© ${new Date().getFullYear()} Vault</span><span>Simulações, não garantias.</span></footer></section></main>`;
}

function activateWorkspace(user: AuthUser): void {
  setStorageScope(user.id);
  state.profiles = USE_MOCKS ? readProfiles([]) : readApiProfiles([]);
  if (USE_MOCKS && state.profiles.length === 0 && !hasInitializedProfiles()) {
    state.profiles = [createAccountProfile(user)];
    writeProfiles(state.profiles);
  } else if (USE_MOCKS && !hasInitializedProfiles()) {
    markProfilesInitialized();
  }
  const persistedActiveId = readActiveProfileId();
  state.activeProfileId = state.profiles.some((profile) => profile.id === persistedActiveId)
    ? persistedActiveId
    : state.profiles[0]?.id ?? null;
  writeActiveProfileId(state.activeProfileId);
  state.lastSimulation = readLastSimulation();
  state.currentSimulation = state.lastSimulation;
  draft = readDraft() ?? structuredClone(activeProfile() ?? createEmptyProfile());
  state.page = 'dashboard';
  mobileNavOpen = false;
}

/* ---------- Aviso (pop-up) de despesas elevadas ----------
 * O diálogo é montado fora de #app para sobreviver às re-renderizações da interface
 * e para não apagar os toasts. Fechar por qualquer caminho (botão, X ou Escape) registra
 * o aviso como visto para os valores atuais do perfil; ele só reaparece se os valores mudarem.
 */
let expenseAlertHost: HTMLElement | null = null;
let expenseAlertReturnFocus: HTMLElement | null = null;

function expenseAlertMarkup(alert: ExpenseAlert): string {
  const critical = alert.level === 'critical';
  const figures: [string, string][] = [
    ['Renda mensal', alert.income > 0 ? money(alert.income) : 'Não informada'],
    ['Saídas mensais', money(alert.monthlyOutflow)],
    ['Reservas', money(alert.reserves)],
  ];
  return `<div class="alert-overlay"><div class="alert-dialog alert-${alert.level}" role="alertdialog" aria-modal="true" aria-labelledby="expense-alert-title" aria-describedby="expense-alert-desc" tabindex="-1">
    <div class="alert-head"><span class="alert-badge">${icon('alert')} ${critical ? 'Alerta crítico' : 'Atenção'}</span><button type="button" class="icon-button" data-alert-action="ack" aria-label="Fechar aviso">${icon('close')}</button></div>
    <h2 id="expense-alert-title">${critical ? 'Suas despesas estão muito altas' : 'Suas despesas estão elevadas'}</h2>
    <p id="expense-alert-desc">No perfil <strong>${escapeHtml(alert.profileName)}</strong>, o nível de despesas pode prejudicar sua capacidade de atravessar imprevistos.</p>
    <ul class="alert-reasons">${alert.reasons.map((reason) => `<li><strong>${escapeHtml(reason.title)}</strong><span>${escapeHtml(reason.detail)}</span></li>`).join('')}</ul>
    <dl class="alert-figures">${figures.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    ${alert.topCategories.length ? `<p class="alert-extra"><strong>Maiores categorias de despesa:</strong> ${alert.topCategories.map((item) => `${escapeHtml(item.category)} (${money(item.amount)})`).join(', ')}.${alert.nonEssentialExpenses > 0 ? ` ${money(alert.nonEssentialExpenses)} das despesas estão marcadas como não essenciais.` : ''}</p>` : ''}
    <p class="fine-print">Indicador descritivo calculado com os dados cadastrados neste perfil. Não é uma avaliação de crédito nem aconselhamento financeiro.</p>
    <div class="alert-actions"><button type="button" class="button button-quiet" data-alert-action="ack">Entendi</button><button type="button" class="button button-primary" data-alert-action="review">Revisar despesas ${icon('arrow')}</button></div>
  </div></div>`;
}

function closeExpenseAlert(acknowledge: ExpenseAlert | null, restoreFocus = true): void {
  if (!expenseAlertHost) return;
  expenseAlertHost.remove();
  expenseAlertHost = null;
  if (acknowledge) writeExpenseAlertAck(acknowledge.profileId, acknowledge.signature);
  const previous = expenseAlertReturnFocus;
  expenseAlertReturnFocus = null;
  if (restoreFocus) {
    if (previous && document.contains(previous)) previous.focus();
    else document.querySelector<HTMLElement>('#main-content')?.focus({ preventScroll: true });
  }
}

function openExpenseAlert(alert: ExpenseAlert): void {
  closeExpenseAlert(null, false);
  expenseAlertReturnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const host = document.createElement('div');
  host.id = 'expense-alert-host';
  host.innerHTML = expenseAlertMarkup(alert);
  host.addEventListener('click', (event) => {
    const action = (event.target as HTMLElement).closest<HTMLElement>('[data-alert-action]')?.dataset.alertAction;
    if (action === 'ack') closeExpenseAlert(alert);
    if (action === 'review') {
      closeExpenseAlert(alert, false);
      const profile = state.profiles.find((item) => item.id === alert.profileId);
      if (profile) {
        state.activeProfileId = profile.id;
        writeActiveProfileId(profile.id);
        if (draft.id !== profile.id) { draft = structuredClone(profile); writeDraft(draft); }
      }
      state.page = 'profile';
      mobileNavOpen = false;
      render();
      document.querySelector<HTMLElement>('#main-content')?.focus({ preventScroll: true });
    }
  });
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); closeExpenseAlert(alert); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...host.querySelectorAll<HTMLElement>('button:not([disabled])')];
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    const current = document.activeElement;
    if (event.shiftKey && (current === first || current === host.querySelector('.alert-dialog'))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && current === last) { event.preventDefault(); first.focus(); }
  });
  document.body.append(host);
  expenseAlertHost = host;
  host.querySelector<HTMLElement>('.alert-dialog')?.focus();
}

/** Abre o pop-up quando o perfil completo tem despesas elevadas e o usuário ainda não viu este aviso. */
function maybeShowExpenseAlert(profile: FinancialProfile | null | undefined, force = false): void {
  if (!authUser || !profile || validateProfile(profile)) return;
  const alert = assessExpenses(profile);
  if (!alert) return;
  if (!force && readExpenseAlertAck(profile.id) === alert.signature) return;
  openExpenseAlert(alert);
}

/** Chave da última tela exibida: as animações de entrada só rodam quando ela muda. */
let lastRenderKey: string | null = null;

const prefersReducedMotion = (): boolean =>
  document.documentElement.dataset.motion === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Conta de zero até o valor final (elementos com data-countup). Pula a animação com "reduzir movimento". */
function animateCounters(scope: ParentNode): void {
  if (prefersReducedMotion()) return;
  scope.querySelectorAll<HTMLElement>('[data-countup]').forEach((element) => {
    const target = Number(element.dataset.countup);
    if (!Number.isFinite(target)) return;
    const finalText = element.textContent ?? '';
    const format = (value: number): string => element.dataset.countupFormat === 'money' ? money(value) : String(Math.round(value));
    const duration = 900;
    const startedAt = performance.now();
    element.textContent = format(0);
    const tick = (now: number): void => {
      if (!element.isConnected) return;
      const progress = Math.min(1, (now - startedAt) / duration);
      element.textContent = progress < 1 ? format(target * (1 - Math.pow(1 - progress, 3))) : finalText;
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function render(): void {
  applyPreferences();
  const renderKey = authUser ? `app:${state.page}` : `auth:${authView}`;
  const entering = renderKey !== lastRenderKey;
  lastRenderKey = renderKey;
  if (!authUser) {
    root!.innerHTML = authScreen();
    if (entering) root!.querySelector('.auth-screen')?.classList.add('enter');
    return;
  }
  const content = ({
    dashboard: dashboardPage,
    profile: profilePage,
    simulation: simulationPage,
    result: resultPage,
    settings: settingsPage,
    help: helpPage,
  } as const)[state.page]();
  root!.innerHTML = shell(content);
  if (entering) {
    root!.querySelector('#main-content')?.classList.add('enter');
    animateCounters(root!);
  }
}

function readProfileForm(): FinancialProfile {
  const form = document.querySelector<HTMLFormElement>('#profile-form');
  if (!form) return draft;
  const readRows = <T>(kind: 'income' | 'fixedExpenses' | 'variableExpenses' | 'reserves' | 'debts', build: (row: HTMLElement) => T): T[] =>
    [...form.querySelectorAll<HTMLElement>(`[data-items="${kind}"] .item-row`)].map(build);
  const name = form.querySelector<HTMLInputElement>('[name="profileName"]')?.value.trim() ?? '';
  const description = form.querySelector<HTMLTextAreaElement>('[name="profileDescription"]')?.value.trim() ?? '';
  const income = readRows('income', (row) => ({ id: row.dataset.itemId ?? makeItemId('inc'), name: row.querySelector<HTMLInputElement>('[data-list-name]')?.value.trim() ?? '', amount: parseMoneyInput(row.querySelector<HTMLInputElement>('[data-list-amount]')?.value ?? '0'), fixed: row.querySelector<HTMLInputElement>('[data-list-fixed]')?.checked ?? true }));
  const readExpense = (kind: 'fixedExpenses' | 'variableExpenses'): ExpenseItem[] => readRows(kind, (row) => ({
    id: row.dataset.itemId ?? makeItemId('exp'),
    name: row.querySelector<HTMLInputElement>('[data-list-name]')?.value.trim() ?? '',
    amount: parseMoneyInput(row.querySelector<HTMLInputElement>('[data-list-amount]')?.value ?? '0'),
    category: row.querySelector<HTMLSelectElement>('[data-list-category]')?.value ?? 'Outros',
    essential: row.querySelector<HTMLInputElement>('[data-list-essential]')?.checked ?? false,
  }));
  const reserves = readRows('reserves', (row) => ({ id: row.dataset.itemId ?? makeItemId('res'), name: row.querySelector<HTMLInputElement>('[data-list-name]')?.value.trim() ?? '', amount: parseMoneyInput(row.querySelector<HTMLInputElement>('[data-list-amount]')?.value ?? '0') }));
  const debts = readRows('debts', (row) => ({ id: row.dataset.itemId ?? makeItemId('debt'), name: row.querySelector<HTMLInputElement>('[data-list-name]')?.value.trim() ?? '', balance: parseMoneyInput(row.querySelector<HTMLInputElement>('[data-list-amount]')?.value ?? '0'), monthlyPayment: parseMoneyInput(row.querySelector<HTMLInputElement>('[data-list-payment]')?.value ?? '0') }));
  return { ...draft, name, description, income, fixedExpenses: readExpense('fixedExpenses'), variableExpenses: readExpense('variableExpenses'), reserves, debts };
}

function validateProfile(profile: FinancialProfile): string | null {
  if (!profile.name) return 'Informe um nome para o perfil.';
  const allRows = [...profile.income, ...profile.fixedExpenses, ...profile.variableExpenses, ...profile.reserves];
  if (allRows.some((item) => !item.name || !Number.isFinite(item.amount) || item.amount < 0)) return 'Revise os itens financeiros. Todos precisam de nome e valor válido.';
  if (profile.debts.some((item) => !item.name || item.balance < 0 || item.monthlyPayment < 0)) return 'Revise os dados das dívidas.';
  if (![...profile.fixedExpenses, ...profile.variableExpenses].length) return 'Cadastre ao menos uma despesa para preparar uma simulação.';
  if (!profile.reserves.length) return 'Cadastre ao menos uma fonte de reserva.';
  return null;
}

function collectSelectedPolicy(): Policy {
  return selectedPolicy;
}

function collectSelectedScenario(): MockScenario {
  return selectedScenario;
}

function applyAccessibilityChange(key: keyof AccessibilitySettings, value: AccessibilitySettings[keyof AccessibilitySettings]): void {
  state.preferences.accessibility = { ...state.preferences.accessibility, [key]: value };
  render();
  toast('Preferência de acessibilidade atualizada.', 'success');
}

async function runSimulation(): Promise<void> {
  // O seletor da tela é a fonte da verdade do que o usuário vê; mantém o estado alinhado a ele.
  const pickerId = document.querySelector<HTMLSelectElement>('#simulation-profile-select')?.value;
  if (pickerId && pickerId !== state.activeProfileId && state.profiles.some((item) => item.id === pickerId)) {
    state.activeProfileId = pickerId;
    writeActiveProfileId(pickerId);
  }
  const selectedProfileId = state.activeProfileId;
  const currentProfile = state.profiles.find((item) => item.id === selectedProfileId) ?? null;
  const profile = currentProfile ? structuredClone(currentProfile) : null;
  if (!profile) {
    toast('Cadastre ou consulte um perfil antes de iniciar a simulação.', 'error');
    return;
  }
  const profileError = validateProfile(profile);
  if (profileError) {
    toast(`Complete o perfil financeiro antes de simular: ${profileError}`, 'error');
    state.page = 'profile';
    draft = structuredClone(profile);
    render();
    return;
  }
  const policy = collectSelectedPolicy();
  const scenario = collectSelectedScenario();
  running = true;
  runningPhase = 'sending';
  render();
  try {
    let result: SimulationResult;
    if (USE_MOCKS) {
      await new Promise((resolve) => window.setTimeout(resolve, 400));
      runningPhase = 'processing';
      render();
      await new Promise((resolve) => window.setTimeout(resolve, 1300));
      result = createMockSimulation(profile, policy, scenario);
    } else {
      const persistedProfile = await profileApi.get(profile.id);
      const localTotals = profileTotals(profile);
      const apiTotals = profileTotals(persistedProfile);
      const localFixedIncome = profile.income.filter((item) => item.fixed !== false).reduce((total, item) => total + item.amount, 0);
      const localVariableIncome = profile.income.filter((item) => item.fixed === false).reduce((total, item) => total + item.amount, 0);
      const apiFixedIncome = persistedProfile.income.filter((item) => item.fixed !== false).reduce((total, item) => total + item.amount, 0);
      const apiVariableIncome = persistedProfile.income.filter((item) => item.fixed === false).reduce((total, item) => total + item.amount, 0);
      const comparisons: Array<[string, number, number]> = [
        ['renda mensal', localTotals.income, apiTotals.income],
        ['renda fixa', localFixedIncome, apiFixedIncome],
        ['renda variável', localVariableIncome, apiVariableIncome],
        ['despesas mensais', localTotals.expenses, apiTotals.expenses],
        ['reservas', localTotals.reserves, apiTotals.reserves],
        ['parcelas mensais de dívidas', localTotals.debtPayments, apiTotals.debtPayments],
        ['saldo total das dívidas', localTotals.debts, apiTotals.debts],
      ];
      const differences = comparisons.filter(([, local, remote]) => Math.abs(local - remote) > 0.01);
      if (differences.length) {
        const details = differences.map(([label, local, remote]) => `${label}: tela ${money(local)} / API ${money(remote)}`).join('; ');
        throw new ApiError(`Os dados exibidos para o perfil "${profile.name}" não correspondem ao cadastro salvo no backend (${details}). A simulação foi cancelada para evitar um resultado calculado com valores diferentes dos exibidos. Abra o perfil financeiro e salve novamente os dados para criar um novo cadastro na API; depois selecione esse novo perfil.`, 409);
      }
      const needsDetailedExpenses = policy !== 'standard' || scenario === 'currency-devaluation' || scenario === 'natural-disaster';
      const expectedDetail = profileToCreatePayload(profile).detalhamentoCenario as Record<string, number>;
      const savedDetail = persistedProfile.apiScenarioData;
      if (needsDetailedExpenses && !savedDetail?.detailKnown) {
        throw new ApiError(`O perfil "${profile.name}" foi cadastrado antes do detalhamento de despesas e categorias exigido por esta combinação de política/cenário. A simulação foi cancelada para evitar um cálculo aproximado. Envie os dados do perfil novamente para criar um novo cadastro e selecione o novo ID.`, 409);
      }
      if (savedDetail?.detailKnown) {
        const detailComparisons: Array<[string, number, number]> = [
          ['despesas fixas essenciais', expectedDetail.despesasFixasEssenciais, savedDetail.fixedEssentialExpenses],
          ['despesas fixas não essenciais', expectedDetail.despesasFixasNaoEssenciais, savedDetail.fixedNonEssentialExpenses],
          ['despesas variáveis essenciais', expectedDetail.despesasVariaveisEssenciais, savedDetail.variableEssentialExpenses],
          ['despesas variáveis não essenciais', expectedDetail.despesasVariaveisNaoEssenciais, savedDetail.variableNonEssentialExpenses],
          ['sensibilidade cambial das despesas fixas essenciais', expectedDetail.cambioFixasEssenciais, savedDetail.fixedCurrencySensitiveEssential],
          ['sensibilidade cambial das despesas fixas não essenciais', expectedDetail.cambioFixasNaoEssenciais, savedDetail.fixedCurrencySensitiveNonEssential],
          ['sensibilidade cambial das despesas variáveis essenciais', expectedDetail.cambioVariaveisEssenciais, savedDetail.variableCurrencySensitiveEssential],
          ['sensibilidade cambial das despesas variáveis não essenciais', expectedDetail.cambioVariaveisNaoEssenciais, savedDetail.variableCurrencySensitiveNonEssential],
          ['moradia fixa essencial', expectedDetail.moradiaFixasEssenciais, savedDetail.fixedHousingEssential],
          ['moradia fixa não essencial', expectedDetail.moradiaFixasNaoEssenciais, savedDetail.fixedHousingNonEssential],
          ['moradia variável essencial', expectedDetail.moradiaVariaveisEssenciais, savedDetail.variableHousingEssential],
          ['moradia variável não essencial', expectedDetail.moradiaVariaveisNaoEssenciais, savedDetail.variableHousingNonEssential],
        ];
        const detailDifferences = detailComparisons.filter(([, local, remote]) => Math.abs(local - remote) > 0.01);
        if (detailDifferences.length) {
          const labels = detailDifferences.map(([label]) => label).join(', ');
          throw new ApiError(`O detalhamento de ${labels} na tela diverge do cadastro salvo na API. A simulação foi cancelada. Salve o perfil como um novo cadastro e selecione seu novo ID.`, 409);
        }
      }
      result = await simulationApi.run(profile.id, policy, scenario, (status) => {
        if (status === 'submitted') runningPhase = 'submitted';
        if (status === 'processing') runningPhase = 'processing';
        if (running) render();
      });
    }
    if (result.profileId !== profile.id) {
      throw new Error('A simulação retornou um resultado associado a outro perfil. O resultado não foi salvo.');
    }
    result.profileSnapshot = result.profileSnapshot ?? buildProfileSnapshot(profile);
    if (!USE_MOCKS && result.monthlyResults.length && result.profileSnapshot) {
      const firstMonth = result.monthlyResults[0];
      const incomeConsidered = firstMonth.income ?? 0;
      result.profileSnapshot = {
        ...result.profileSnapshot,
        effective: {
          incomeConsidered,
          incomeIgnored: Math.max(0, result.profileSnapshot.income - incomeConsidered),
          expenses: Math.max(0, firstMonth.projectedExpenses - firstMonth.inflationImpact),
          debtPayments: firstMonth.debtPayments ?? 0,
          reserves: firstMonth.startingBalance,
        },
      };
    }
    state.currentSimulation = result;
    state.lastSimulation = result;
    writeLastSimulation(result);
    state.page = 'result';
    running = false;
    runningPhase = 'sending';
    render();
    toast(result.status === 'failed' || result.status === 'timeout' ? 'A simulação não foi concluída.' : 'Resultado da simulação recebido.', result.status === 'failed' || result.status === 'timeout' ? 'error' : 'success');
  } catch (error) {
    running = false;
    runningPhase = 'sending';
    render();
    const message = error instanceof ApiError ? error.message : 'Ocorreu um erro inesperado durante a simulação.';
    toast(message, 'error');
  }
}

root.addEventListener('click', async (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (!action) return;
  switch (action) {
    case 'auth-view': {
      authView = target.dataset.view as typeof authView;
      authFeedback = null;
      recoverySubmitted = false;
      recoveryEmail = '';
      render();
      root!.querySelector<HTMLInputElement>('input:not([disabled])')?.focus();
      break;
    }
    case 'logout': {
      closeExpenseAlert(null, false);
      clearAuthSession();
      authUser = null;
      authView = 'login';
      authFeedback = null;
      recoverySubmitted = false;
      recoveryEmail = '';
      mobileNavOpen = false;
      render();
      break;
    }
    case 'navigate': {
      const page = target.dataset.page as AppState['page'];
      if (page && page in pageMeta) {
        if (page === 'result' && !selectedResult()) state.page = 'simulation';
        else state.page = page;
        mobileNavOpen = false;
        render();
        document.querySelector<HTMLElement>('#main-content')?.focus({ preventScroll: true });
      }
      break;
    }
    case 'open-mobile-nav': mobileNavOpen = true; render(); break;
    case 'close-mobile-nav': mobileNavOpen = false; render(); break;
    case 'dismiss-toast': { const region = document.querySelector('#toast-region'); if (region) region.innerHTML = ''; break; }
    case 'cycle-theme': {
      const sequence = ['light', 'dark', 'system'] as const;
      const current = sequence.indexOf(state.preferences.theme);
      state.preferences.theme = sequence[(current + 1) % sequence.length];
      render(); toast(`Tema ${state.preferences.theme === 'system' ? 'automático' : state.preferences.theme === 'dark' ? 'escuro' : 'claro'} ativado.`, 'success');
      break;
    }
    case 'set-theme': {
      state.preferences.theme = target.dataset.value as Preferences['theme'];
      render(); toast('Tema atualizado.', 'success'); break;
    }
    case 'set-font': {
      state.preferences.accessibility.fontScale = target.dataset.value as AccessibilitySettings['fontScale'];
      render(); toast('Tamanho do texto atualizado.', 'success'); break;
    }
    case 'select-profile': {
      const requestedId = target.dataset.id ?? null;
      if (!state.profiles.some((item) => item.id === requestedId)) break;
      state.activeProfileId = requestedId;
      writeActiveProfileId(state.activeProfileId);
      const selected = activeProfile();
      if (selected) { draft = structuredClone(selected); writeDraft(draft); }
      state.page = 'profile'; render();
      maybeShowExpenseAlert(selected);
      break;
    }
    case 'move-profile': {
      if (running) { toast('Aguarde a simulação terminar antes de reorganizar os perfis.', 'info'); break; }
      const profileId = target.dataset.id;
      const direction = target.dataset.direction;
      const index = state.profiles.findIndex((item) => item.id === profileId);
      const nextIndex = index + (direction === 'up' ? -1 : direction === 'down' ? 1 : 0);
      if (index < 0 || nextIndex < 0 || nextIndex >= state.profiles.length) break;
      const reordered = [...state.profiles];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
      state.profiles = reordered;
      if (USE_MOCKS) writeProfiles(state.profiles);
      else writeApiProfiles(state.profiles);
      render();
      toast('Ordem dos perfis atualizada e salva neste navegador.', 'success');
      break;
    }
    case 'delete-profile': {
      if (running) { toast('Aguarde a simulação terminar antes de excluir um perfil.', 'info'); break; }
      const profileId = target.dataset.id;
      if (!profileId) break;
      const profileIndex = state.profiles.findIndex((item) => item.id === profileId);
      if (profileIndex < 0) break;
      const profileToDelete = state.profiles[profileIndex];
      const targetLabel = USE_MOCKS ? 'deste navegador' : 'do banco de dados do Vault';
      const confirmed = window.confirm(`Excluir o perfil “${profileToDelete.name}”?\n\nEsta ação removerá os dados financeiros ${targetLabel} e também excluirá as simulações associadas. Esta operação não pode ser desfeita.`);
      if (!confirmed) break;
      target.setAttribute('disabled', 'true');
      try {
        if (!USE_MOCKS) await profileApi.delete(profileId);
        state.profiles = state.profiles.filter((item) => item.id !== profileId);
        if (USE_MOCKS) writeProfiles(state.profiles);
        else writeApiProfiles(state.profiles);
        clearExpenseAlertAck(profileToDelete.id);
        if (state.activeProfileId === profileId) {
          const nextProfile = state.profiles[Math.min(profileIndex, state.profiles.length - 1)] ?? null;
          state.activeProfileId = nextProfile?.id ?? null;
          writeActiveProfileId(state.activeProfileId);
        }
        if (draft.id === profileId) {
          draft = structuredClone(activeProfile() ?? createEmptyProfile());
          writeDraft(draft);
        }
        const retainedResult = [state.currentSimulation, state.lastSimulation].find((item) => item && item.profileId !== profileId) ?? null;
        if (state.currentSimulation?.profileId === profileId || state.lastSimulation?.profileId === profileId) {
          state.currentSimulation = retainedResult;
          state.lastSimulation = retainedResult;
          writeLastSimulation(retainedResult);
        }
        if (state.page === 'result' && !selectedResult()) state.page = 'simulation';
        render();
        toast(`Perfil “${profileToDelete.name}” excluído${USE_MOCKS ? ' deste navegador' : ' do servidor'}.`, 'success');
      } catch (error) {
        target.removeAttribute('disabled');
        toast(error instanceof ApiError ? error.message : 'Não foi possível excluir o perfil.', 'error');
      }
      break;
    }
    case 'new-draft': {
      draft = createEmptyProfile(); state.page = 'profile'; render(); break;
    }
    case 'save-draft': {
      draft = readProfileForm();
      writeDraft(draft);
      render();
      toast('Rascunho salvo neste navegador. O perfil do servidor não foi alterado.', 'success');
      break;
    }
    case 'add-row': {
      draft = readProfileForm();
      const kind = target.dataset.list as keyof Pick<FinancialProfile, 'income' | 'fixedExpenses' | 'variableExpenses' | 'reserves' | 'debts'>;
      const id = makeItemId(kind);
      if (kind === 'income') draft.income.push({ id, name: '', amount: 0, fixed: true });
      if (kind === 'fixedExpenses' || kind === 'variableExpenses') draft[kind].push({ id, name: '', amount: 0, category: 'Outros', essential: false });
      if (kind === 'reserves') draft.reserves.push({ id, name: '', amount: 0 });
      if (kind === 'debts') draft.debts.push({ id, name: '', balance: 0, monthlyPayment: 0 });
      render(); break;
    }
    case 'remove-row': {
      draft = readProfileForm();
      const kind = target.dataset.list as keyof Pick<FinancialProfile, 'income' | 'fixedExpenses' | 'variableExpenses' | 'reserves' | 'debts'>;
      const id = target.dataset.id;
      if (kind && id) {
        (draft[kind] as { id: string }[]) = (draft[kind] as { id: string }[]).filter((item) => item.id !== id);
        render();
      }
      break;
    }
    case 'show-expense-alert': maybeShowExpenseAlert(activeProfile(), true); break;
    case 'run-simulation': await runSimulation(); break;
  }
});

root.addEventListener('change', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    if (target.dataset.setting === 'highContrast') applyAccessibilityChange('highContrast', target.checked);
    if (target.dataset.setting === 'reduceMotion') applyAccessibilityChange('reduceMotion', target.checked);
    if (target.name === 'policy' && ['standard', 'economic', 'emergency'].includes(target.value)) { selectedPolicy = target.value as Policy; refreshScenarioPreview(); }
    if (target.name === 'scenario' && mockScenarios.some((scenario) => scenario.value === target.value)) { selectedScenario = target.value as MockScenario; refreshScenarioPreview(); }
  }
  if (target instanceof HTMLSelectElement && target.id === 'simulation-profile-select') {
    const selected = state.profiles.find((item) => item.id === target.value);
    if (!selected) return;
    state.activeProfileId = selected.id;
    writeActiveProfileId(selected.id);
    draft = structuredClone(selected);
    writeDraft(draft);
    render();
    toast(`Perfil “${selected.name}” selecionado para a simulação.`, 'success');
    maybeShowExpenseAlert(selected);
  }
});

root.addEventListener('submit', async (event) => {
  const form = event.target as HTMLFormElement;
  const kind = form.dataset.form;
  if (form.id === 'login-form') {
    event.preventDefault();
    if (!USE_MOCKS) { authFeedback = { type: 'info', message: 'A autenticação da API ainda não foi definida. Ative o modo Mock para testar o acesso local.' }; render(); return; }
    const email = form.querySelector<HTMLInputElement>('[name="email"]')?.value.trim() ?? '';
    const password = form.querySelector<HTMLInputElement>('[name="password"]')?.value ?? '';
    const remember = form.querySelector<HTMLInputElement>('[name="remember"]')?.checked ?? false;
    if (!email || !password) { authFeedback = { type: 'error', message: 'Informe seu e-mail e sua senha.' }; render(); return; }
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) { submit.disabled = true; submit.innerHTML = '<span class="spinner"></span> Validando acesso...'; }
    try {
      const user = await signInLocalAccount(email, password, remember);
      if (!user) { authFeedback = { type: 'error', message: 'E-mail ou senha não conferem. Verifique os dados ou crie uma conta demonstrativa.' }; render(); return; }
      authUser = user;
      authFeedback = null;
      activateWorkspace(user);
      render();
      maybeShowExpenseAlert(activeProfile());
    } catch (error) {
      authFeedback = { type: 'error', message: error instanceof Error ? error.message : 'Não foi possível validar o acesso neste navegador.' };
      render();
    }
    return;
  } else if (form.id === 'register-form') {
    event.preventDefault();
    if (!USE_MOCKS) { authFeedback = { type: 'info', message: 'O cadastro via API depende de um endpoint de autenticação ainda não especificado.' }; render(); return; }
    const name = form.querySelector<HTMLInputElement>('[name="name"]')?.value.trim() ?? '';
    const email = form.querySelector<HTMLInputElement>('[name="email"]')?.value.trim() ?? '';
    const password = form.querySelector<HTMLInputElement>('[name="password"]')?.value ?? '';
    const confirmPassword = form.querySelector<HTMLInputElement>('[name="confirmPassword"]')?.value ?? '';
    const accepted = form.querySelector<HTMLInputElement>('[name="acceptDemo"]')?.checked ?? false;
    if (name.length < 2) { authFeedback = { type: 'error', message: 'Informe seu nome com pelo menos 2 caracteres.' }; render(); return; }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authFeedback = { type: 'error', message: 'Informe um endereço de e-mail válido.' }; render(); return; }
    if (password.length < 8) { authFeedback = { type: 'error', message: 'Sua senha precisa ter pelo menos 8 caracteres.' }; render(); return; }
    if (password !== confirmPassword) { authFeedback = { type: 'error', message: 'As senhas não são iguais. Confira os dois campos.' }; render(); return; }
    if (!accepted) { authFeedback = { type: 'error', message: 'Confirme que entende o funcionamento da conta demonstrativa.' }; render(); return; }
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) { submit.disabled = true; submit.innerHTML = '<span class="spinner"></span> Criando conta...'; }
    try {
      const user = await registerLocalAccount(name, email, password, true);
      authUser = user;
      authFeedback = null;
      activateWorkspace(user);
      render();
    } catch (error) {
      authFeedback = { type: 'error', message: error instanceof Error ? error.message : 'Não foi possível criar a conta demonstrativa.' };
      render();
    }
    return;
  } else if (form.id === 'forgot-form') {
    event.preventDefault();
    const email = form.querySelector<HTMLInputElement>('[name="email"]')?.value.trim() ?? '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authFeedback = { type: 'error', message: 'Informe um endereço de e-mail válido.' }; render(); return; }
    authFeedback = null;
    recoveryEmail = email;
    recoverySubmitted = true;
    render();
    return;
  }
  if (form.id === 'profile-form') {
    event.preventDefault();
    draft = readProfileForm();
    const error = validateProfile(draft);
    if (error) { toast(error, 'error'); return; }
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button) { button.disabled = true; button.innerHTML = '<span class="spinner"></span> Salvando...'; }
    let savedMessage = '';
    try {
      if (USE_MOCKS) {
        const existing = state.profiles.find((item) => item.id === draft.id);
        const saved = existing
          ? { ...structuredClone(draft), id: existing.id, createdAt: existing.createdAt }
          : { ...structuredClone(draft), id: makeItemId('perfil'), createdAt: new Date().toISOString() };
        state.profiles = existing
          ? state.profiles.map((item) => item.id === existing.id ? saved : item)
          : [...state.profiles, saved];
        writeProfiles(state.profiles);
        state.activeProfileId = saved.id;
        writeActiveProfileId(state.activeProfileId);
        draft = structuredClone(saved);
        savedMessage = existing ? 'Perfil atualizado neste navegador.' : 'Perfil demonstrativo cadastrado com sucesso.';
      } else {
        const created = await profileApi.create(draft);
        if (!created.id || created.id.startsWith('draft-')) throw new ApiError('A resposta do cadastro não apresentou um identificador de perfil. Verifique o DTO do endpoint POST /perfis.', 200);
        state.profiles = [...state.profiles.filter((item) => item.id !== created.id), created];
        writeApiProfiles(state.profiles);
        state.activeProfileId = created.id;
        writeActiveProfileId(state.activeProfileId);
        draft = structuredClone(created);
        savedMessage = 'Perfil enviado e retornado pela API.';
      }
      writeDraft(draft);
      render();
      toast(savedMessage, 'success');
      maybeShowExpenseAlert(activeProfile());
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Não foi possível salvar o perfil.';
      render();
      toast(message, 'error');
    }
  } else if (kind === 'lookup-profile') {
    event.preventDefault();
    const input = form.querySelector<HTMLInputElement>('[name="profileId"]');
    const id = input?.value.trim();
    if (!id) return;
    try {
      const loaded = await profileApi.get(id);
      if (!loaded.id) loaded.id = id;
      state.profiles = [...state.profiles.filter((item) => item.id !== loaded.id), loaded];
      writeApiProfiles(state.profiles);
      state.activeProfileId = loaded.id;
      writeActiveProfileId(state.activeProfileId);
      draft = structuredClone(loaded);
      render(); toast('Perfil consultado com sucesso.', 'success');
      maybeShowExpenseAlert(activeProfile());
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Não foi possível consultar o perfil.', 'error');
    }
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mobileNavOpen) { mobileNavOpen = false; render(); }
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (state.preferences.theme === 'system') applyPreferences();
});

if (!USE_MOCKS && !state.lastSimulation) state.currentSimulation = null;
if (!USE_MOCKS && state.profiles.length === 0) draft = readDraft() ?? createEmptyProfile();
render();
maybeShowExpenseAlert(activeProfile());
