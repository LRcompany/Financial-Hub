import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/browser'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3333/api'

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include', // manda o cookie de sessão — sem isso toda rota autenticada vira 401
    ...options,
  })
  if (!response.ok) {
    throw new Error(`Falha na requisição: ${path} (${response.status})`)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return response.json() as Promise<T>
}

export interface Category {
  id: string
  name: string
  type: 'income' | 'expense'
  kind: CategoryKind
  // Conta pra meta diária de gasto (20/11). Fora = aluguel, contas, usina;
  // vale pra árvore (mãe fora tira as filhas junto).
  countsForDailyGoal?: boolean
  children?: Category[]
}

export interface Transaction {
  id: string
  date: string
  type: 'income' | 'expense'
  description: string
  amount: number
  isTransfer: boolean
  category: Category | null
  // Categoria-mãe junto da folha ("Transporte > Compra") — null quando não
  // tem categoria. Prefere isso a `category.name` sozinho pra exibição
  // (pedido do Luiz, 05/09: sempre mostrar a categoria-mãe junto).
  categoryPath: string | null
  broker: { id: string; name: string } | null
  // "manual" | "pluggy" | "ofx_import" — usado junto com `externalId` pra
  // decidir se dá pra apagar (14/09, ver comentário em `externalId`).
  source: string
  // Some quando a reconciliação (ver pluggyTransactionSync.ts) confirma um
  // lançamento manual contra a transação real do banco — nesse momento o
  // registro passa a ter `externalId` de verdade MAS continua com
  // `source: "manual"` de propósito (categoria escolhida à mão nunca é
  // sobrescrita). Por isso "pode apagar" nunca é só `source === "manual"`:
  // precisa ser `source === "manual" && externalId == null` — um manual já
  // CONFIRMADO pelo banco não pode mais ser apagado, senão o app mostraria
  // menos dinheiro gasto do que realmente saiu da conta.
  externalId: string | null
  // true = lançado manualmente adiantado, ainda esperando o sync da Pluggy
  // confirmar contra a fatura real (ver pluggyTransactionSync.ts).
  awaitingPluggyMatch: boolean
  // Compra parcelada (08/09) — "parcela 1 de 6" pra ESTA transação
  // especificamente (a que já aconteceu). Null pra compra à vista.
  installmentNumber: number | null
  totalInstallments: number | null
  // Anotação livre do Luiz pra quando a Pluggy manda nome genérico (ex:
  // "MASTERCARD" em vez do comerciante real) — puramente documental (08/09).
  note: string | null
  // Boleto/fatura real que cobre mais de uma categoria — aluguel+água+gás+
  // internet+seguro cobrados juntos, por exemplo (14/09). Vazio pra
  // transação normal; quando tem 1+ item, a `category`/`categoryPath` da
  // Transaction em si deixa de valer pra exibição — mostra "Dividida em N
  // categorias" e a soma dos `splits[].amount` sempre bate com `amount`.
  splits: TransactionSplit[]
}

export interface TransactionSplit {
  id: string
  categoryId: string
  categoryPath: string | null
  amount: number
}

export interface UncategorizedTransactionGroup {
  description: string
  count: number
  totalAmount: number
  lastDate: string
  ids: string[]
  // Cada transação do grupo (mais recente primeiro) — pra escolher qual
  // dividir quando o grupo tem mais de uma.
  items: { id: string; amount: number; date: string; broker: string | null; note: string | null }[]
  // Bancos/cartões de onde vieram as compras do grupo (30/11).
  brokers: string[]
  installmentNumber: number | null
  totalInstallments: number | null
}

export type CategoryKind = 'essential' | 'non_essential' | 'investment'

// Saúde dos dados (27/10) — regras de integridade conferidas no servidor
// (ver backend/src/services/integrity.ts). "erro" = número errado na tela;
// "aviso" = dado incompleto/velho que pode distorcer um número.
export interface DataHealthRef {
  kind: 'transaction' | 'installment' | 'broker' | 'snapshot' | 'receipt'
  id: string
}
export interface DataHealthItem {
  key: string // usado pra "é assim mesmo" (ignorar pra sempre)
  label: string
  ref?: DataHealthRef
}
// Como resolver cada aviso (27/10) — vira um botão no painel.
export type DataHealthAction = 'auto-fix' | 'categorize' | 'update-broker' | 'reconnect' | 'review'
export interface DataHealthIssue {
  id: string
  severity: 'erro' | 'aviso'
  title: string
  detail: string
  action: DataHealthAction
  items: DataHealthItem[] // no máximo 20
  total: number
}
export interface DataHealth {
  checkedAt: string
  ok: boolean
  issues: DataHealthIssue[]
}

export interface BudgetCategory {
  categoryId: string // "uncategorized" = gasto sem categoria (27/10)
  name: string
  kind: CategoryKind | 'uncategorized'
  parentId: string | null
  parentName: string | null
  // false = categoria com gasto mas sem meta no mês (27/10): conta no total,
  // aparece como "sem meta", nunca como "estourou".
  hasTarget: boolean
  planned: number
  // Já inclui a parcela futura comprometida (UpcomingInstallment) que vence
  // dentro do mês, mesmo sem a Pluggy ter confirmado ainda (09/09: "a
  // parcela que fiz... é assim a lógica correta"). `spentProjected` é só a
  // fatia dela dentro do total, pra marcar "projetado" na tela.
  spent: number
  spentProjected: number
  previousSpent: number
}

export interface CategoryBreakdownRow {
  id: string
  date: string
  description: string
  rawDescription: string | null
  amount: number
  category: string | null
  installmentNumber?: number | null
  totalInstallments?: number | null
}

export interface CategoryBreakdown {
  transactions: CategoryBreakdownRow[]
  projected: CategoryBreakdownRow[]
}

export interface BudgetReviewCategory {
  categoryId: string
  name: string
  path: string
  kind: CategoryKind
  previousSpent: number
  // Quanto do mês passado foi parcela, e quanto de parcela em aberto vence
  // neste mês (01/10) — `currentInstallments` é o que pré-preenche a meta.
  previousInstallments: number
  currentInstallments: number
  currentTarget: number | null
}

export interface BudgetSummary {
  month: number
  year: number
  // Todo o bloco de gasto diário é do MÊS DA QUERY (02/10, pedido do Luiz:
  // "volto pra setembro e o box do gasto diário não atualiza"). Mês atual =
  // dia 1 até hoje; mês passado = mês inteiro; mês futuro = vazio.
  isCurrentMonth: boolean
  // Meta vigente no fim da janela (hoje, ou último dia do mês passado).
  dailyGoal: number | null
  // Último dia da janela com gasto de verdade lançado — a Pluggy sincroniza
  // com atraso, então "hoje" quase sempre aparece R$0 sem ser gasto zero de
  // verdade. Null se não teve gasto nenhum no período.
  lastDayWithSpend: { date: string; amount: number } | null
  monthlyAvgDailySpend: number
  previousMonthlyAvgDailySpend: number
  // "Quantos dias fiquei abaixo da meta" (07/09) — daysWithGoal é o
  // denominador (dia sem meta cadastrada não entra em nenhum dos dois).
  daysUnderGoal: number
  daysWithGoal: number
  // Um item por dia da janela. `breakdown` = de onde veio o gasto daquele
  // dia, maior primeiro (15/09), agrupado por compra; `projected: true`
  // quando é parcela ainda não confirmada pela Pluggy (já soma no `amount`).
  // `amount` = o que pesa na meta diária (20/11): gasto variável do dia + a
  // fatia diluída das parcelas do mês; categoria fora da meta não entra.
  // `fullAmount` = tudo que saiu no dia; `variable` = só o variável lançado.
  dailyDays: {
    date: string
    amount: number
    fullAmount: number
    variable: number
    projected: number
    goal: number | null
    breakdown: { label: string; value: number; projected: boolean }[]
  }[]
  totalPlanned: number
  totalSpent: number
  // Livre pra gastar hoje (20/11) — só no mês corrente com meta. Negativo =
  // "passou R$ X". Ver backend/src/services/dailyAllowance.ts.
  freeToday: {
    amount: number
    goal: number
    daysLeft: number
    installmentsThisMonth: number
    variableSpentUntilYesterday: number
    variableSpentToday: number
  } | null
  // Gasto projetado (20/11): já lançado + contas com meta ainda não lançadas
  // no mês. null fora do mês corrente.
  projectedMonthTotal: number | null
  pendingBills: { categoryId: string; path: string; planned: number }[]
  previousTotalSpent: number // mês anterior inteiro, mesmo livro-razão (27/10)
  totalProjected: number
  totalIncome: number
  previousTotalIncome: number
  incomeFromProjects: number
  // Últimos 12 meses de entrada (terminando no mês navegado) — gráfico "Por
  // mês" dentro do box "Entradas do mês".
  incomeByMonth: { label: string; value: number }[]
  categories: BudgetCategory[]
  // Maior gasto do mês (08/09, relatório mensal) — null quando não teve
  // nenhuma compra ainda nesse mês.
  biggestPurchase: {
    description: string
    amount: number
    date: string
    category: string | null
    installmentNumber: number | null
    totalInstallments: number | null
  } | null
}

export interface CreditCard {
  broker: string
  name: string
  usedAmount: number
  availableLimit: number | null
  creditLimit: number | null
  minimumPayment: number | null
  dueDate: string | null
  brand: string | null
  estimated: boolean
}

export interface UpcomingInstallment {
  id: string
  dueDate: string
  description: string
  note: string | null
  amount: number
  category: string | null
  cardLabel: string | null
  // "parcela 6 de 10" — null pra parcela importada da planilha (sem esse
  // detalhe de origem), sempre presente pra parcela vinda do sync da Pluggy.
  installmentNumber: number | null
  totalInstallments: number | null
}

export interface UpcomingInstallmentsSummary {
  total: number
  // Compras cuja ÚLTIMA parcela vence no mês pedido (24/09) — maior valor
  // primeiro. `endingTotal` = quanto deixa de sair por mês a partir do
  // mês seguinte.
  ending: UpcomingInstallment[]
  endingTotal: number
  byCard: { card: string; amount: number }[]
  byMonth: { month: number; year: number; amount: number }[]
  installments: UpcomingInstallment[]
}

export interface InstallmentGroup {
  description: string
  note: string | null
  amount: number
  cardLabel: string | null
  categoryId: string | null
  categoryPath: string | null
  count: number
  // Quantas parcelas dessa MESMA compra já aconteceram de verdade
  // (Transaction, não UpcomingInstallment) — 08/09. `count` continua sendo
  // só as futuras (é o que os botões Salvar/Excluir desse grupo operam).
  paidCount: number
  firstDueDate: string
  lastDueDate: string
  // Total de parcelas da compra — automático (derivado) ou corrigido à mão
  // na modal "Revisar parcelas". Null quando não dá pra saber (parcela de
  // planilha sem correção manual ainda).
  totalInstallments: number | null
  ids: string[]
}

export interface LeafCategoryOption {
  id: string
  path: string
}

export interface WealthGoal {
  id: string
  targetAmount: number
  monthlyContribution: number
}

export interface YearBreakdown {
  year: number
  startBalance: number
  // Aporte planejado do ANO (meses do plano naquele ano × aporte mensal).
  // 2026 conta de setembro (início do Command OS); o último ano, até o mês
  // em que bate a meta.
  contribution: number
  fromMonth: number
  toMonth: number
  endBalance: number
  // Aportado REAL no ano até agora — só vem preenchido na linha do ano
  // corrente (nos anos futuros da projeção não existe "real" ainda).
  realContribution: number | null
  // Planejado do início do plano no ano até o mês consultado — base do "%".
  plannedSoFar: number | null
}

export interface Projection {
  monthsToGoal: number
  projectedDate: string
}

export interface WealthOverview {
  hasData: boolean
  total?: number
  previousTotal?: number
  allocation: { label: string; value: number }[]
  evolution: { label: string; value: number }[]
  investedThisMonth?: number
  investedLastMonth?: number | null
  // Histórico mês a mês de quanto entrou de aporte novo (não é o total
  // investido acumulado, é a variação de cada mês) — alimenta o gráfico
  // "Investido por mês" no Dashboard.
  // `breakdown` (13/10): de onde veio o valor do mês, por "Corretora · Tipo"
  // (positivo = aporte, negativo = resgate). Conta corrente fica de fora.
  investedByMonth: {
    label: string
    value: number
    // Rendimento do mês (20/11) = endValue − startValue − value − initialBalance,
    // carteira sem conta corrente e com aplicação em trânsito.
    returnValue?: number | null
    initialBalance?: number
    startValue?: number | null
    endValue?: number
    // `items` (17/12): cada aplicação/resgate do mês, com data quando vem da
    // corretora; `date` null = variação do investido daquele ativo.
    breakdown: { label: string; value: number; items?: { date: string | null; label: string; value: number }[] }[]
  }[]
  returnThisMonth?: number | null
  initialBalanceThisMonth?: number
  portfolioStart?: number | null
  portfolioEnd?: number | null
  transitThisMonth?: number
  // Proventos (dividendo/JCP/rendimento) recebidos no período — dado real
  // via GET /investments/{id}/transactions (11/09), só existe pra Ação/FII;
  // null = "não se aplica" ou "ainda não sincronizado", nunca 0 fake.
  dividendsThisMonth?: number | null
  dividendsLastMonth?: number | null
  // Proventos por mês do ANO-CALENDÁRIO corrente (janeiro até o mês atual,
  // nunca mistura ano passado — mesmo critério de "Recebido no ano" em
  // Projetos), separado Ação x FII x Fundo (`fundo` é lançamento manual,
  // pedido do Luiz pro VALORA — a Pluggy não manda dividendo desse tipo)
  // pro gráfico empilhado em Patrimônio. `{tipo}Breakdown` = de onde veio a
  // grana daquele mês DENTRO daquele tipo (por ativo, maior primeiro) —
  // pedido do Luiz (11/09, refinado 14/09: hover agora é por cor/segmento,
  // não por mês inteiro misturado). Vazio quando nenhum ativo daquele tipo
  // pagou nesse mês.
  dividendsByMonth: {
    label: string
    acao: number
    fii: number
    fundo: number
    acaoBreakdown: { label: string; value: number }[]
    fiiBreakdown: { label: string; value: number }[]
    fundoBreakdown: { label: string; value: number }[]
  }[]
  dividendsThisYear?: number
  movers: { category: string; changePct: number }[]
  // Variação por ATIVO no mês, já descontado aporte (só valorização) — melhor→pior.
  positionMovers: { label: string; type: string; marketValue: number; changePct: number }[]
  // Proventos do mês pedido, por ativo, maior primeiro.
  dividendsBreakdown: { label: string; type: string; value: number }[]
  wealthGoal: WealthGoal | null
  /** Retorno médio mensal REAL (%), calculado do histórico de PositionSnapshot
   * — null quando não tem pelo menos 2 meses de dado pra calcular. */
  avgMonthlyReturnPct: number | null
  projection: Projection | null
  yearlyBreakdown: YearBreakdown[]
}

export interface ProjectsSummary {
  grossRevenue: number
  netRevenue: number
  taxEstimatedTotal: number
  taxPaidTotal: number
  hasEstimatedTax: boolean
  receivedThisMonth: number
  receivedLastMonth: number
  receivedThisYear: number
  // Média mensal do ano corrente (janeiro até o mês atual) — nunca mistura
  // mês do ano passado, mesmo critério de receivedThisYear.
  avgMonthlyThisYear: number
  // Média de renda (20/11): últimos 12 meses ÷ 12, sempre. `last12MissingMonths`
  // = meses da janela antes do primeiro recebimento registrado ("dez/2025").
  avgMonthlyLast12: number
  last12MissingMonths: string[]
  taxPaidThisYear: number
  outstanding: number
  outstandingLastMonth: number
  supplierPaid: number
  supplierOutstanding: number
  totalDaysWorked: number
  finalizedCount: number
  openCount: number
  monthlyReceived: { label: string; value: number }[]
  clientRevenue: { label: string; value: number }[]
  clientContractValue: { label: string; value: number }[]
  activeProjects: {
    id: string
    name: string
    client: string
    status: string
    contractValue: number
    received: number
  }[]
  bestProjectThisMonth: { name: string; received: number } | null
  // Projetos que bateram 100% recebido dentro do mês pedido (15/09, pedido
  // do Luiz no relatório mensal: "cadê os projetos entregues?") — não existe
  // marcação manual de entrega, é derivado: entrega = data do recebimento
  // que fechou o contrato (confirmado com o Luiz: "a entrega está
  // relacionada ao pagamento total do projeto"). Vazio quando nenhum
  // projeto fechou o contrato nesse mês específico.
  // Projetos que COMEÇARAM no mês, imposto (DAS) pago no mês e dias distintos
  // ÚTEIS trabalhados no mês.
  startedThisMonth: { id: string; name: string; client: string; contractValue: number; startDate: string }[]
  taxPaidThisMonth: number
  workedDaysThisMonth: number
  // Valor da diária (01/10): contrato ÷ dias úteis do projeto inteiro, nos
  // projetos em andamento no mês (média ponderada). null = nenhum projeto com fim.
  dailyRateThisMonth: number | null
  deliveredThisMonth: { id: string; name: string; client: string; contractValue: number; deliveryDate: string }[]
}

export interface Client {
  id: string
  name: string
  isForeign: boolean
}

export interface Supplier {
  id: string
  name: string
}

export interface ProjectSupplierCostSummary {
  id: string
  supplierId: string
  supplierName: string
  agreedAmount: number
  installmentCount: number
  paid: number
}

export interface ProjectListItem {
  id: string
  client: { id: string; name: string; isForeign: boolean }
  name: string
  startDate: string
  endDate: string | null
  contractValue: number
  // Contrato em moeda estrangeira (07/09) — só informativo, nunca substitui
  // contractValue (que continua em BRL e alimenta DAS/receita/"a receber").
  contractValueForeign: number | null
  currency: string | null // ex: "USD" — null = projeto 100% BRL
  hasInvoice: boolean
  installmentCount: number
  status: 'em_andamento' | 'pausado' | 'cancelado' | 'finalizado'
  // Fechamento (06/10): contrato estrangeiro fecha pelo recebido na moeda
  // dele ("currency"), BRL pelo recebido ("received"), ou à mão ("manual").
  // Fechado → `effectiveValue` = o que caiu na conta, e `difference` =
  // recebido − contrato em BRL (variação cambial, diferença acordada...).
  closedBy: 'currency' | 'received' | 'manual' | null
  closedAt: string | null
  closedManually: boolean
  effectiveValue: number
  difference: number
  daysTotal: number | null
  received: number
  remaining: number
  receivedForeign: number | null
  remainingForeign: number | null
  supplierCost: number
  supplierPaid: number
  taxAmount: number
  taxEstimated: boolean
  net: number
  yieldPerDay: number | null
  receiptYears: number[]
  suppliers: ProjectSupplierCostSummary[]
}

export interface ProjectReceipt {
  id: string
  installmentNumber: number
  amount: number
  paymentDate: string
  // Recebimento em moeda estrangeira (07/09) — extrato real da Wise/etc.
  grossAmountForeign: number | null
  feeAmount: number | null
  iofAmount: number | null
  // Moeda recebida ≠ do contrato (09/12): bruto/tarifa/IOF nessa moeda;
  // settledForeign = quanto da fatura (moeda do contrato) isso quita.
  currency: string | null
  settledForeign: number | null
}

export interface SupplierPayment {
  id: string
  installmentNumber: number
  amount: number
  paymentDate: string
}

export interface ProjectDetail {
  id: string
  clientId: string
  client: Client
  name: string
  startDate: string
  endDate: string | null
  contractValue: number
  contractValueForeign: number | null
  currency: string | null
  hasInvoice: boolean
  installmentCount: number
  status: string
  receipts: ProjectReceipt[]
  supplierCosts: {
    id: string
    supplierId: string
    supplier: Supplier
    agreedAmount: number
    installmentCount: number
    payments: SupplierPayment[]
  }[]
}

export interface TaxPayment {
  id: string
  competenceMonth: number
  competenceYear: number
  totalRevenue: number
  amountPaid: number
  paymentDate: string
}

export interface DailyGoalEntry {
  id: string
  amount: number
  effectiveFrom: string
}

export interface Position {
  // brokerId/securityId (11/09) — endereçam a posição de verdade (o `broker`
  // abaixo é só o NOME pra exibir). Usados pelo botão "+ Rendimento"
  // (lançamento manual de provento pra Fundo, ver ManualDividendModal).
  brokerId: string
  securityId: string
  broker: string
  name: string
  ticker: string | null
  investedAmount: number
  marketValue: number
  // Valor do mês anterior da MESMA posição (broker+ativo) — só usado pra
  // "Conta Corrente" (08/09), que mostra variação de saldo em vez de
  // rentabilidade (não existe cota/preço/investido pra saldo parado). Null
  // no primeiro mês que a posição existe (não tem "antes" pra comparar).
  previousMarketValue: number | null
  currency: string
  fxRateToBRL: number | null
  month: number
  year: number
  quantity: number | null
  unitValue: number | null
  isin: string | null
  issuer: string | null
  dueDate: string | null
  fixedAnnualRate: number | null
  rateLabel: string | null
  ratePeriodicity: string | null
  // Proventos do mês (11/09) — real via Pluggy pra Ação/FII, lançado à mão
  // pra Fundo (botão "+ Rendimento", pedido do Luiz pro VALORA — a Pluggy
  // não manda essa transação pra esse tipo). null = "não se aplica" pra
  // outro tipo de ativo, ou "ainda sem dado esse mês".
  dividends: number | null
  // Proventos do mês ANTERIOR da mesma posição — alimenta a seta de MonthDelta
  // na coluna "Proventos" (pedido do Luiz, 11/09: "quero saber se foi maior ou
  // menor que o mês passado"). Null quando o mês anterior não tem provento
  // coletado (primeira vez, ou ativo que não paga) — sem seta fingindo 0.
  previousDividends: number | null
  // Acumulado desde sempre (11/09, "quanto eu recebi desse ativo desde o
  // início até agora?") — soma de todo DividendPayment já registrado pra
  // essa posição, sem filtro de mês/ano. Null = nunca teve provento.
  totalDividends: number | null
}

// Um lançamento (mês/ano + valor) na modal "+ Rendimento" — ver
// ManualDividendModal.tsx.
export interface DividendPayment {
  id: string
  brokerId: string
  securityId: string
  month: number
  year: number
  amount: number
}

export interface PositionsByType {
  type: string
  isBroker: boolean
  total: number
  positions: Position[]
}

export interface Broker {
  id: string
  name: string
  scope: string
  dataSource: string
  pluggyConnectorId: string | null
  onchainAddress: string | null
  lastSyncedAt: string | null
  archivedAt: string | null
}

export interface BrokerPosition {
  securityId: string
  name: string
  type: string
  currency: string
  quantity: number | null
  unitValue: number | null
  marketValue: number
  investedAmount: number
  lastUpdated: string
}

export interface PositionFieldConfig {
  currency: 'USD' | 'BRL' | 'selectable'
  showType: boolean
  showQuantity: boolean
  showUnitValue: boolean
  showInvestedAmount: boolean
  fixedType?: string
  excludeSecurityNames?: string[]
}

export interface ContributionAsset {
  securityId: string
  securityName: string
  ticker: string | null
  type: string
  currency: string
  brokerId: string
  brokerName: string
  investedAmount: number
}

export interface Contribution {
  id: string
  date: string
  amount: number
  currency: string
  amountBRL: number
  note: string | null
  securityId: string
  securityName: string
  brokerId: string
  brokerName: string
}

export interface NewContributionInput {
  securityId?: string
  newSecurity?: { name: string; ticker?: string; type: string; currency: 'BRL' | 'USD' }
  brokerId?: string
  newBroker?: { name: string }
  amount: number
  currency: 'BRL' | 'USD'
  date: string
  note?: string
}

export interface AuthStatus {
  authenticated: boolean
  hasPinConfigured: boolean
  hasWebauthnCredential: boolean
}

export interface WebauthnCredentialInfo {
  id: string
  deviceLabel: string
  createdAt: string
}

async function sendJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? `Falha (${response.status})`)
  return data as T
}

const postForAuth = <T>(path: string, body?: unknown) => sendJson<T>('POST', path, body)
const postJson = <T>(path: string, body?: unknown) => sendJson<T>('POST', path, body)
const putJson = <T>(path: string, body?: unknown) => sendJson<T>('PUT', path, body)

export const api = {
  health: () => request<{ status: string; time: string }>('/health'),
  authStatus: () => request<AuthStatus>('/auth/status'),
  authSetup: (pin: string) => postForAuth<{ ok: true }>('/auth/setup', { pin }),
  authLogin: (pin: string) => postForAuth<{ ok: true }>('/auth/login', { pin }),
  authLogout: () => postForAuth<{ ok: true }>('/auth/logout'),
  changePin: async (currentPin: string, newPin: string) => {
    const response = await fetch(`${API_URL}/auth/pin`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ currentPin, newPin }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao trocar a senha (${response.status})`)
    return data as { ok: true }
  },
  webauthnCredentials: () => request<WebauthnCredentialInfo[]>('/auth/webauthn/credentials'),
  deleteWebauthnCredential: (id: string) =>
    request<{ ok: true }>(`/auth/webauthn/${id}`, { method: 'DELETE' }),
  webauthnRegisterOptions: () => postForAuth<PublicKeyCredentialCreationOptionsJSON>('/auth/webauthn/register-options'),
  webauthnRegisterVerify: (response: RegistrationResponseJSON, deviceLabel: string) =>
    postForAuth<{ ok: true }>('/auth/webauthn/register-verify', { response, deviceLabel }),
  webauthnLoginOptions: () => postForAuth<PublicKeyCredentialRequestOptionsJSON>('/auth/webauthn/login-options'),
  webauthnLoginVerify: (response: AuthenticationResponseJSON) =>
    postForAuth<{ ok: true }>('/auth/webauthn/login-verify', { response }),
  brokers: () => request<Broker[]>('/brokers'),
  syncBroker: (id: string) => request<{ synced: true; count: number }>(`/brokers/${id}/sync`, { method: 'POST' }),
  archiveBroker: async (id: string) => {
    const response = await fetch(`${API_URL}/brokers/${id}/archive`, { method: 'POST', credentials: 'include' })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao arquivar a conexão (${response.status})`)
    return data as Broker
  },
  unarchiveBroker: async (id: string) => {
    const response = await fetch(`${API_URL}/brokers/${id}/unarchive`, { method: 'POST', credentials: 'include' })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao desarquivar a conexão (${response.status})`)
    return data as Broker
  },
  pluggyConnectToken: (itemId?: string) =>
    request<{ accessToken: string }>('/pluggy/connect-token', {
      method: 'POST',
      body: JSON.stringify(itemId ? { itemId } : {}),
    }),
  linkPluggyBroker: (itemId: string, connectorName: string) =>
    request<Broker>('/pluggy/link-broker', {
      method: 'POST',
      body: JSON.stringify({ itemId, connectorName }),
    }),
  contributionAssets: () => request<ContributionAsset[]>('/contributions/assets'),
  contributions: (params?: { securityId?: string; brokerId?: string }) => {
    const query = new URLSearchParams()
    if (params?.securityId) query.set('securityId', params.securityId)
    if (params?.brokerId) query.set('brokerId', params.brokerId)
    const qs = query.toString()
    return request<Contribution[]>(`/contributions${qs ? `?${qs}` : ''}`)
  },
  createContribution: (input: NewContributionInput) => postJson<Contribution>('/contributions', input),
  deleteContribution: (id: string) => request<void>(`/contributions/${id}`, { method: 'DELETE' }),
  transactions: (params?: { month?: number; year?: number }) => {
    const query = params?.month && params?.year ? `?month=${params.month}&year=${params.year}` : ''
    return request<Transaction[]>(`/transactions${query}`)
  },
  uncategorizedTransactionGroups: () =>
    request<{ total: number; groups: UncategorizedTransactionGroup[]; categories: LeafCategoryOption[] }>(
      '/transactions/uncategorized-groups'
    ),
  categorizeTransactionGroup: (ids: string[], categoryId: string) =>
    request<{ updated: number }>('/transactions/group', { method: 'PUT', body: JSON.stringify({ ids, categoryId }) }),
  updateTransactionNote: (id: string, note: string | null) =>
    request<{ id: string; note: string | null }>(`/transactions/${id}/note`, { method: 'PUT', body: JSON.stringify({ note }) }),
  deleteTransaction: (id: string) => request<void>(`/transactions/${id}`, { method: 'DELETE' }),
  // Divide um boleto/fatura real em N categorias (14/09) — substitui
  // qualquer split anterior dessa transação, nunca incrementa. `putJson`
  // (não `request`) pra surgir a mensagem real de validação do backend
  // (ex: "a soma das categorias precisa bater com o valor da transação").
  splitTransaction: (id: string, splits: { categoryId: string; amount: number }[]) =>
    putJson<void>(`/transactions/${id}/split`, { splits }),
  clearTransactionSplit: (id: string) => request<void>(`/transactions/${id}/split`, { method: 'DELETE' }),
  transactionLeafCategories: () => request<LeafCategoryOption[]>('/transactions/leaf-categories'),
  createTransaction: (input: { date: string; type: 'income' | 'expense'; description: string; amount: number; categoryId?: string; brokerId?: string }) =>
    postJson<Transaction>('/transactions', input),
  categories: () => request<Category[]>('/categories'),
  createCategory: async (input: { name: string; type?: 'income' | 'expense'; kind?: CategoryKind; parentId?: string }) => {
    const response = await fetch(`${API_URL}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao criar categoria (${response.status})`)
    return data as Category
  },
  updateCategory: async (id: string, input: { name?: string; kind?: CategoryKind; countsForDailyGoal?: boolean }) => {
    const response = await fetch(`${API_URL}/categories/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao atualizar categoria (${response.status})`)
    return data as Category
  },
  deleteCategory: async (id: string) => {
    const response = await fetch(`${API_URL}/categories/${id}`, { method: 'DELETE', credentials: 'include' })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao excluir categoria (${response.status})`)
    return data as { deleted: true }
  },
  budgetSummary: (params?: { month?: number; year?: number }) => {
    const query = params?.month && params?.year ? `?month=${params.month}&year=${params.year}` : ''
    return request<BudgetSummary>(`/budget-summary${query}`)
  },
  budgetCategoryBreakdown: (categoryIds: string[], month: number, year: number) =>
    request<CategoryBreakdown>(
      `/budget-summary/category-breakdown?month=${month}&year=${year}&categoryIds=${categoryIds.join(',')}`
    ),
  wealthOverview: (params?: { month: number; year: number }) => {
    const query = params?.month && params?.year ? `?month=${params.month}&year=${params.year}` : ''
    return request<WealthOverview>(`/wealth-overview${query}`)
  },
  setWealthGoal: (input: { targetAmount?: number; monthlyContribution?: number }) =>
    request<WealthGoal>('/wealth-goal', { method: 'PUT', body: JSON.stringify(input) }),
  dailyGoalHistory: () => request<DailyGoalEntry[]>('/daily-goal/history'),
  budgetReview: (month: number, year: number) =>
    request<{ categories: BudgetReviewCategory[] }>(`/budget-target/review?month=${month}&year=${year}`),
  setBudgetTarget: (categoryId: string, month: number, year: number, plannedAmount: number) =>
    request<{ id: string }>('/budget-target', {
      method: 'PUT',
      body: JSON.stringify({ categoryId, month, year, plannedAmount }),
    }),
  copyBudgetFromPreviousMonth: (month: number, year: number) =>
    request<{ copied: number; skippedExisting: number }>('/budget-target/copy-from-previous-month', {
      method: 'POST',
      body: JSON.stringify({ month, year }),
    }),
  creditCards: (params?: { month?: number; year?: number }) => {
    const query = params?.month && params?.year ? `?month=${params.month}&year=${params.year}` : ''
    return request<{ cards: CreditCard[] }>(`/credit-cards${query}`)
  },
  upcomingInstallments: (params?: { month?: number; year?: number }) => {
    const query = params?.month && params?.year ? `?month=${params.month}&year=${params.year}` : ''
    return request<UpcomingInstallmentsSummary>(`/upcoming-installments${query}`)
  },
  installmentGroups: () =>
    request<{ groups: InstallmentGroup[]; knownCards: string[]; categories: LeafCategoryOption[] }>('/upcoming-installments/groups'),
  updateInstallmentGroup: (
    ids: string[],
    changes: { cardLabel?: string | null; amount?: number; categoryId?: string | null; note?: string | null; totalInstallments?: number | null }
  ) =>
    request<{ updated: number }>('/upcoming-installments/group', { method: 'PUT', body: JSON.stringify({ ids, ...changes }) }),
  deleteInstallmentGroup: (ids: string[]) =>
    request<{ deleted: number }>('/upcoming-installments/group', { method: 'DELETE', body: JSON.stringify({ ids }) }),
  setDailyGoal: (amount: number) => request<DailyGoalEntry>('/daily-goal', { method: 'POST', body: JSON.stringify({ amount }) }),
  deleteDailyGoal: (id: string) => request<void>(`/daily-goal/${id}`, { method: 'DELETE' }),
  projectsSummary: (params?: { month?: number; year?: number }) => {
    const parts: string[] = []
    if (params?.month) parts.push(`month=${params.month}`)
    if (params?.year) parts.push(`year=${params.year}`)
    return request<ProjectsSummary>(`/projects-summary${parts.length ? `?${parts.join('&')}` : ''}`)
  },
  clients: () => request<Client[]>('/clients'),
  createClient: (input: { name: string; isForeign?: boolean }) => postJson<Client>('/clients', input),
  updateClient: (id: string, input: { name?: string; isForeign?: boolean }) => putJson<Client>(`/clients/${id}`, input),
  suppliers: () => request<Supplier[]>('/suppliers'),
  createSupplier: (name: string) => postJson<Supplier>('/suppliers', { name }),
  projects: () => request<ProjectListItem[]>('/projects'),
  project: (id: string) => request<ProjectDetail>(`/projects/${id}`),
  createProject: (input: {
    clientId: string
    name: string
    startDate: string
    endDate?: string | null
    contractValue: number
    hasInvoice: boolean
    installmentCount?: number
    contractValueForeign?: number | null
    currency?: string | null
  }) => postJson<{ id: string }>('/projects', input),
  updateProject: (
    id: string,
    input: Partial<{
      clientId: string
      name: string
      startDate: string
      endDate: string | null
      contractValue: number
      hasInvoice: boolean
      installmentCount: number
      status: 'em_andamento' | 'pausado' | 'cancelado'
      contractValueForeign: number | null
      currency: string | null
      // Finalizar (true) ou reabrir (false) à mão — cliente pagou a menos ou a mais.
      closedManually: boolean
    }>
  ) => putJson<{ id: string }>(`/projects/${id}`, input),
  createProjectReceipt: (input: {
    projectId: string
    installmentNumber?: number
    amount: number
    paymentDate: string
    grossAmountForeign?: number | null
    feeAmount?: number | null
    iofAmount?: number | null
    currency?: string | null
    settledForeign?: number | null
  }) => postJson<ProjectReceipt>('/project-receipts', input),
  deleteProjectReceipt: (id: string) => request<{ deleted: true }>(`/project-receipts/${id}`, { method: 'DELETE' }),
  // Só projeto sem recebimento e sem pagamento a fornecedor (13/10) — o
  // backend recusa (409) os outros, que só podem ser cancelados.
  deleteProject: (id: string) => request<{ deleted: true }>(`/projects/${id}`, { method: 'DELETE' }),
  createProjectSupplierCost: (input: { projectId: string; supplierId: string; agreedAmount: number; installmentCount?: number }) =>
    postJson<{ id: string }>('/project-supplier-costs', input),
  createSupplierPayment: (input: { projectSupplierCostId: string; installmentNumber?: number; amount: number; paymentDate: string }) =>
    postJson<SupplierPayment>('/supplier-payments', input),
  taxPayments: () => request<TaxPayment[]>('/tax-payments'),
  taxPaymentPreview: (month: number, year: number) =>
    request<{ totalRevenue: number; alreadyExists: boolean }>(`/tax-payments/preview?month=${month}&year=${year}`),
  createTaxPayment: (input: { competenceMonth: number; competenceYear: number; totalRevenue?: number; amountPaid: number; paymentDate: string }) =>
    postJson<TaxPayment>('/tax-payments', input),
  // `month/year` (02/10): carteira como estava naquele mês (Patrimônio com
  // seletor de mês). Sem params = snapshot mais recente.
  positions: (params?: { month: number; year: number }) =>
    request<{ hasData: boolean; byType: PositionsByType[] }>(
      `/positions${params ? `?month=${params.month}&year=${params.year}` : ''}`
    ),
  fxRate: (currency: 'USD' | 'EUR' = 'USD') => request<{ currency: string; rate: number; usdToBrl?: number }>(`/fx-rate?currency=${currency}`),
  dataHealth: () => request<DataHealth>('/data-health'),
  fixDataHealth: (issueId: string) => postJson<{ fixed: number; health: DataHealth }>(`/data-health/fix/${issueId}`),
  ignoreDataHealthItem: (key: string) => postJson<{ health: DataHealth }>('/data-health/ignore', { key }),
  categorizeDataHealthItems: (refs: DataHealthRef[], categoryId: string) =>
    postJson<{ updated: number; health: DataHealth }>('/data-health/categorize', { refs, categoryId }),
  // Lançamento manual de provento (11/09) — botão "+ Rendimento" em posição
  // tipo Fundo (a Pluggy não manda dividendo pra esse tipo, ver pluggySync.ts
  // no backend). `date` no formato "AAAA-MM-DD" (só o mês/ano importam — o
  // dia é só pra o Luiz lembrar quando recebeu). Reenviar pro mesmo mês
  // SUBSTITUI o valor (corrige um lançamento errado sem apagar antes).
  dividendPayments: (brokerId: string, securityId: string) =>
    request<{ payments: DividendPayment[] }>(`/dividend-payments?brokerId=${brokerId}&securityId=${securityId}`),
  addDividendPayment: (input: { brokerId: string; securityId: string; date: string; amount: number }) =>
    postJson<{ payment: DividendPayment }>('/dividend-payments', input),
  deleteDividendPayment: (id: string) => request<{ deleted: true }>(`/dividend-payments/${id}`, { method: 'DELETE' }),
  brokerPositions: (brokerId: string) =>
    request<{ positions: BrokerPosition[]; brokerLastSyncedAt: string | null; fieldConfig: PositionFieldConfig }>(`/brokers/${brokerId}/positions`),
  updateBrokerPositions: async (
    brokerId: string,
    positions: {
      securityId?: string
      name: string
      type: string
      currency: string
      quantity: number | null
      unitValue: number | null
      marketValue: number
      investedAmount: number | null
    }[]
  ) => {
    const response = await fetch(`${API_URL}/brokers/${brokerId}/positions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ positions }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error ?? `Falha ao salvar as posições (${response.status})`)
    return data as { saved: true; count: number; month: number; year: number }
  },
  positionsHistory: (group: string, params?: { month: number; year: number }) =>
    request<{ history: { label: string; value: number }[] }>(
      `/positions/history?group=${encodeURIComponent(group)}${params ? `&month=${params.month}&year=${params.year}` : ''}`
    ),
}
