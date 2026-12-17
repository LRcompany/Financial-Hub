import { useEffect, useState, type ReactNode } from 'react'
import {
  LineChart,
  PieChart,
  Activity,
  Flag,
  TrendingUp,
  TrendingDown,
  Layers,
  Plus,
  Landmark,
  Building2,
  Bitcoin,
  DollarSign,
  Banknote,
  Coins,
} from 'lucide-react'
import { api, type WealthOverview, type PositionsByType, type Position } from '../lib/api'
import { SmoothLineChart } from '../components/SmoothLineChart'
import { MonthDelta } from '../components/MonthDelta'
import { InvestedByMonthCard } from '../components/InvestedByMonthCard'
import { ClientPieChart } from '../components/ClientPieChart'
import { VerticalBarChart } from '../components/VerticalBarChart'
import { DividendsByMonthChart } from '../components/DividendsByMonthChart'
import { CardHeader } from '../components/CardHeader'
import { HoverCard, HoverRow } from '../components/HoverCard'
import { IconButton } from '../components/IconButton'
import { ReturnBadge } from '../components/ReturnBadge'
import { BalanceChangeBadge } from '../components/BalanceChangeBadge'
import { Input } from '../components/Input'
import { ContributionModal } from '../components/ContributionModal'
import { ManualDividendModal } from '../components/ManualDividendModal'
import { Money } from '../components/Money'
import { currency } from '../lib/format'
import { MonthNavigator } from '../components/MonthNavigator'
import cards from '../styles/cards.module.css'
import styles from './Patrimonio.module.css'

const TYPE_ICONS: Record<string, typeof PieChart> = {
  'Renda Fixa': Landmark,
  Ação: TrendingUp,
  FII: Building2,
  Fundo: Layers,
  Cripto: Bitcoin,
  Moeda: DollarSign,
  'Conta Corrente': Banknote,
}

// "Por corretora" (pizza) não faz sentido pra Cripto — PHANTOM_BTC, PHANTOM_
// ETH, PHANTOM_BASE não são corretoras diferentes de verdade, é a mesma
// carteira dividida por rede (implementação nossa, não escolha do Luiz).
const HIDE_BROKER_BREAKDOWN_TYPES = new Set(['Cripto'])

/** Agrupa e soma marketValue por uma chave (corretora, ativo...), maior
 * primeiro. `breakdown` traz o detalhe por sub-chave (o inverso da
 * agrupada — ex: agrupando por ativo, o breakdown é por corretora) pra
 * alimentar o hover quando o bucket junta mais de uma posição. */
function groupByKey(positions: Position[], keyFn: (p: Position) => string, subKeyFn: (p: Position) => string) {
  const map = new Map<string, Position[]>()
  for (const p of positions) {
    const key = keyFn(p)
    const list = map.get(key) ?? []
    list.push(p)
    map.set(key, list)
  }
  return [...map.entries()]
    .map(([label, items]) => {
      const subMap = new Map<string, number>()
      for (const p of items) subMap.set(subKeyFn(p), (subMap.get(subKeyFn(p)) ?? 0) + p.marketValue)
      return {
        label,
        value: items.reduce((sum, p) => sum + p.marketValue, 0),
        breakdown: [...subMap.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
      }
    })
    .sort((a, b) => b.value - a.value)
}

/** "CDB - BANCO SOFISA S.A." -> "CDB" — a Pluggy detalha o emissor no nome,
 * mas pra ver "quanto tenho em CDB vs Tesouro vs Debênture" isso é ruído. */
function assetLabel(name: string) {
  const idx = name.indexOf(' - ')
  return idx === -1 ? name : name.slice(0, idx).trim()
}

// Ticker só é um nome de verdade pra ação/FII (PETR4, HGLG11). Pra renda fixa
// e fundo, o "código" que a Pluggy manda é um ISIN/identificador interno
// (ex: BRSTNCLF1RL5) — o nome ("CDB - BANCO C6 S.A.") é o que faz sentido ler.
const TICKER_TYPES = new Set(['Ação', 'FII'])
function displayName(p: Position, groupType: string) {
  if (TICKER_TYPES.has(groupType) && p.ticker) return p.ticker
  // Ano de vencimento no nome (11/09, pedido do Luiz: "em vez de deixar o
  // Tesouro LFT, coloca o ano, fica mais fácil pra entender de qual estamos
  // falando") — depois de consolidar lotes por ISIN, duas linhas de
  // "TESOURO DIRETO - LFT" com vencimentos diferentes ficavam com o MESMO
  // nome na tabela, só diferenciáveis pelo hover (ISIN). Vale pra qualquer
  // título com vencimento (Tesouro, CDB, CRA, debênture), não só Tesouro.
  if (p.dueDate) return `${p.name} ${new Date(p.dueDate).getFullYear()}`
  return p.name
}

/** Total em USD de uma box, quando faz sentido mostrar. Nomad (100% em
 * posição USD) usa a taxa gravada de cada posição — mais precisa que uma
 * taxa única pro grupo. Cripto não grava taxa por posição (o preço já sai
 * em BRL direto do CoinGecko), então usa a cotação atual só pra exibição —
 * nunca reescreve o valor guardado, é só uma segunda leitura do mesmo total. */
function groupUsdTotal(group: PositionsByType, liveUsdToBrl: number | null): number | null {
  const usdPositions = group.positions.filter((p) => p.currency === 'USD' && p.fxRateToBRL)
  if (usdPositions.length > 0 && usdPositions.length === group.positions.length) {
    return usdPositions.reduce((sum, p) => sum + p.marketValue / p.fxRateToBRL!, 0)
  }
  if (group.type === 'Cripto' && liveUsdToBrl) {
    return group.total / liveUsdToBrl
  }
  return null
}

// "Moeda" não é um tipo de investimento de verdade pro Luiz — é só como o
// ativo é classificado (moeda estrangeira parada). Nesse caso específico o
// nome da corretora conta mais que o tipo. Ação/FII/Fundo continuam pelo
// tipo mesmo com corretora única — "BTG" duas vezes (Ação e FII) seria
// ambíguo, o tipo é a informação que importa ali.
const BROKER_AS_LABEL_TYPES = new Set(['Moeda'])

/** Conteúdo do hover de detalhe do ativo — cada campo só aparece se a Pluggy
 * (ou o registro manual) realmente tem aquele dado (nunca mostra "—" pra
 * tudo que falta). Usa o `HoverCard` genérico do projeto — mesmo padrão em
 * qualquer lista com detalhe extra pra mostrar no hover do nome do item. */
function assetHoverContent(p: Position) {
  const rows: { label: string; value: ReactNode }[] = []
  if (p.issuer) rows.push({ label: 'Emissor/Gestora', value: p.issuer })
  if (p.rateLabel) {
    // Taxa com indexador (17/11): "105% do CDI", "Selic + 0,11% a.a." — o
    // CDB do Sofisa vinha "0% a.a." porque a taxa dele é % do CDI.
    rows.push({ label: 'Taxa contratada', value: p.rateLabel })
  } else if (p.fixedAnnualRate != null && p.fixedAnnualRate > 0) {
    // Taxa fixa numérica (CDB via Pluggy) — periodicidade é só um detalhe a mais.
    rows.push({ label: 'Taxa contratada', value: `${p.fixedAnnualRate}% a.a.${p.ratePeriodicity ? ` · ${p.ratePeriodicity}` : ''}` })
  } else if (p.ratePeriodicity) {
    // Taxa flutuante (CDI+6% a.a., IPCA+10,84% a.a. — empréstimo P2P tipo
    // INCO) — sem número fixo pra separar, guarda a descrição inteira aqui.
    rows.push({ label: 'Taxa contratada', value: p.ratePeriodicity })
  }
  if (p.dueDate) rows.push({ label: 'Vencimento', value: new Date(p.dueDate).toLocaleDateString('pt-BR') })
  if (p.isin) rows.push({ label: 'ISIN', value: p.isin })
  if (p.quantity != null && p.unitValue != null) {
    rows.push({
      label: 'Posição',
      value: (
        <>
          {p.quantity % 1 === 0 ? p.quantity : p.quantity.toFixed(2)} cotas/ações a <Money>R$ {currency(p.unitValue)}</Money>
        </>
      ),
    })
  }
  if (p.currency === 'USD' && p.fxRateToBRL) {
    rows.push({
      label: 'Valor em USD',
      value: (
        <>
          <Money>US$ {currency(p.marketValue / p.fxRateToBRL)}</Money> (câmbio <Money>R$ {p.fxRateToBRL.toFixed(2)}</Money>)
        </>
      ),
    })
  }
  // Acumulado desde sempre (11/09, pedido do Luiz: "quanto eu recebi de
  // proventos desde o início até agora?") — soma de todo DividendPayment já
  // registrado, não só o mês atual. Só aparece quando tem provento de
  // verdade coletado/lançado alguma vez (nunca R$0 fingindo).
  if (p.totalDividends != null && p.totalDividends > 0) {
    rows.push({ label: 'Proventos totais (acumulado)', value: <Money>R$ {currency(p.totalDividends)}</Money> })
  }
  if (rows.length === 0) return null
  return rows.map((r) => <HoverRow key={r.label} label={r.label} value={r.value} />)
}

const MONTH_ABBR = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "set–dez" quando o plano não cobre o ano inteiro (2026 começa em setembro;
 * o último ano vai até o mês em que bate a meta). Ano cheio = nada. */
function yearPeriod(row: { fromMonth: number; toMonth: number }): string | null {
  if (row.fromMonth === 1 && row.toMonth === 12) return null
  return row.fromMonth === row.toMonth ? MONTH_ABBR[row.fromMonth - 1] : `${MONTH_ABBR[row.fromMonth - 1]}–${MONTH_ABBR[row.toMonth - 1]}`
}

export function Patrimonio() {
  // Mês consultado (02/10, pedido do Luiz: "pode mostrar o mês anterior em
  // patrimônio... não podemos perder o histórico das coisas") — a carteira
  // inteira (total, alocação, posições, proventos, aportes) como estava
  // naquele mês. Nunca mês futuro (não existe snapshot do que não aconteceu).
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [year, setYear] = useState(now.getFullYear())
  const [wealth, setWealth] = useState<WealthOverview | null>(null)
  const [error, setError] = useState(false)

  const [positions, setPositions] = useState<PositionsByType[]>([])
  const [groupHistories, setGroupHistories] = useState<Record<string, { label: string; value: number }[]>>({})
  const [usdToBrl, setUsdToBrl] = useState<number | null>(null)

  const [targetInput, setTargetInput] = useState('')
  const [contributionInput, setContributionInput] = useState('')
  const [savingGoal, setSavingGoal] = useState(false)

  const [showContributionModal, setShowContributionModal] = useState(false)
  // Posição escolhida pra lançar rendimento manual (botão "+ Rendimento",
  // 11/09) — null = modal fechada.
  const [dividendTarget, setDividendTarget] = useState<{ brokerId: string; securityId: string; name: string } | null>(null)

  function load() {
    const period = { month, year }
    api
      .wealthOverview(period)
      .then((w) => {
        setWealth(w)
        setTargetInput(w.wealthGoal ? String(w.wealthGoal.targetAmount) : '')
        setContributionInput(w.wealthGoal ? String(w.wealthGoal.monthlyContribution) : '')
      })
      .catch(() => setError(true))
    api
      .positions(period)
      .then((p) => {
        setPositions(p.byType)
        setGroupHistories({})
        // Evolução por GRUPO (mesmo agrupamento da tela: tipo, ou corretora
        // quando standalone) — nunca por corretora sozinha, isso misturava
        // tipos (ex: BTG entra em Renda Fixa/FII/Ação/Fundo, a evolução de
        // "Ação" mostrava o BTG inteiro, não só as ações).
        p.byType.forEach((g) => {
          api
            .positionsHistory(g.type, period)
            .then((h) => setGroupHistories((prev) => ({ ...prev, [g.type]: h.history })))
            .catch(() => {})
        })
      })
      .catch(() => {})
    api
      .fxRate()
      .then((r) => setUsdToBrl(r.rate))
      .catch(() => {})
  }

  useEffect(load, [month, year])

  async function saveGoal(e: React.FormEvent) {
    e.preventDefault()
    const targetAmount = Number(targetInput)
    const monthlyContribution = Number(contributionInput)
    if (!targetAmount || targetAmount <= 0) return
    setSavingGoal(true)
    try {
      await api.setWealthGoal({ targetAmount, monthlyContribution: monthlyContribution || 0 })
      load()
    } finally {
      setSavingGoal(false)
    }
  }

  if (error) {
    return <div className={cards.emptyState}>Não consegui falar com o backend ainda.</div>
  }
  if (!wealth) {
    return null
  }

  const total = wealth.total ?? 0
  const goalProgress = wealth.wealthGoal ? Math.min((total / wealth.wealthGoal.targetAmount) * 100, 100) : 0


  // Mesma regra das boxes abaixo: corretora única vira o nome dela em vez do
  // tipo genérico ("Moeda" não é onde eu invisto, é só classificação do ativo).
  const allocationData = positions.map((group) => {
    const brokers = new Set(group.positions.map((p) => p.broker))
    const label = BROKER_AS_LABEL_TYPES.has(group.type) && brokers.size === 1 ? [...brokers][0] : group.type
    return { label, value: group.total }
  })

  return (
    <div className={cards.page}>
      <div className={styles.titleRow}>
        <h1 className={cards.pageTitle}>Patrimônio</h1>
        <div className={styles.titleActions}>
          <MonthNavigator
            month={month}
            year={year}
            allowFuture={false}
            onChange={(m, y) => {
              setMonth(m)
              setYear(y)
            }}
          />
          <button className={styles.addContributionBtn} onClick={() => setShowContributionModal(true)}>
            + Registrar aporte
          </button>
        </div>
      </div>

      {showContributionModal && (
        <ContributionModal
          onClose={() => setShowContributionModal(false)}
          onSaved={() => {
            setShowContributionModal(false)
            load()
          }}
        />
      )}

      {dividendTarget && (
        <ManualDividendModal
          brokerId={dividendTarget.brokerId}
          securityId={dividendTarget.securityId}
          securityName={dividendTarget.name}
          onClose={() => setDividendTarget(null)}
          onSaved={load}
        />
      )}

      <div className={cards.grid}>
        {!wealth.hasData && (
          <div className={`${cards.card} ${cards.fullWidth}`}>
            <div className={cards.emptyState}>
              Nenhum snapshot de investimento ainda — conecte um banco em "Mais" ou sincronize uma corretora existente.
            </div>
          </div>
        )}

        {wealth.hasData && (
          <>
            <div className={`${cards.card} ${cards.fullWidth}`}>
              <CardHeader icon={LineChart} title="Evolução do patrimônio" />
              <div className={cards.heroValue} style={{ fontSize: '1.6rem' }}>
                <Money>R$ {currency(total)}</Money>
              </div>
              <div className={cards.chartMeta}>
                <span>Patrimônio total</span>
                <MonthDelta current={total} previous={wealth.previousTotal ?? total} />
              </div>
              {wealth.evolution.length >= 2 ? (
                <SmoothLineChart
                  values={wealth.evolution.map((e) => e.value)}
                  labels={wealth.evolution.map((e) => e.label)}
                  gradientId="patrimonioEvolutionGradient"
                  className={cards.evolutionChart}
                />
              ) : (
                <div className={cards.emptyState}>Ainda sem histórico suficiente pra montar a evolução.</div>
              )}
            </div>

            {/* Aporte do mês (17/12) — mesmo card do Dashboard. */}
            <InvestedByMonthCard wealth={wealth} showDetails />

            <div className={cards.card}>
              <CardHeader icon={PieChart} title="Alocação de investimentos" />
              {allocationData.length > 0 ? (
                <ClientPieChart data={allocationData} />
              ) : (
                <div className={cards.emptyState}>Sem posições pra mostrar alocação ainda.</div>
              )}
            </div>

            <div className={cards.card}>
              <CardHeader icon={Activity} title="Destaques do mês" />
              {wealth.movers.length === 0 && <div className={cards.emptyState}>Sem histórico suficiente pra comparar.</div>}
              {wealth.movers.map((m, i) => (
                <div key={`${m.category}-${i}`} className={cards.moverRow}>
                  <span className={cards.moverTicker}>{m.category}</span>
                  <span className={cards.moverChange}>
                    {m.changePct >= 0 ? (
                      <TrendingUp size={14} className={cards.dirIn} />
                    ) : (
                      <TrendingDown size={14} className={cards.dirOut} />
                    )}
                    {m.changePct >= 0 ? '+' : ''}
                    {m.changePct.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>

            {/* Full-width, embaixo de Alocação+Destaques (pedido do Luiz,
                11/09: "Alocação + Destaque do mês em uma linha e os
                proventos em outra linha") — antes ficava ENTRE os dois,
                quebrando a linha dos dois cards normais sem precisar. */}
            <div className={`${cards.card} ${cards.fullWidth}`}>
              <CardHeader icon={Coins} title="Proventos recebidos" />
              {/* Dividendo/JCP/rendimento — dado real via Pluggy (11/09), só
                  existe pra Ação/FII (Renda Fixa/Fundo/Cripto não têm esse
                  conceito, ficam de fora da conta). null = ainda sem dado
                  coletado (posição sem Ação/FII, ou sync mais antigo que a
                  feature) — nunca mostra R$0,00 fingindo que já sincronizou.
                  Box ocupa a linha inteira (pedido do Luiz, 11/09) porque
                  agora carrega um gráfico mês a mês, não só um número. */}
              {wealth.dividendsThisMonth != null ? (
                <>
                  <div className={cards.heroValue} style={{ fontSize: '1.4rem' }}>
                    <Money>R$ {currency(wealth.dividendsThisMonth)}</Money>
                  </div>
                  <div className={cards.chartMeta}>
                    <span>Recebido este mês</span>
                    {wealth.dividendsLastMonth != null && wealth.dividendsLastMonth > 0 && (
                      <MonthDelta current={wealth.dividendsThisMonth} previous={wealth.dividendsLastMonth} />
                    )}
                  </div>
                  {wealth.dividendsByMonth.length > 0 && <DividendsByMonthChart data={wealth.dividendsByMonth} />}
                  <div className={cards.chartMeta}>
                    <span><Money>R$ {currency(wealth.dividendsThisYear ?? 0)}</Money> recebido no ano</span>
                  </div>
                </>
              ) : (
                <div className={cards.emptyState}>Sem provento coletado ainda pra Ação/FII.</div>
              )}
            </div>

            {/* ---------- uma box por tipo de ativo, com gráficos específicos ---------- */}
            {positions.length === 0 && (
              <div className={`${cards.card} ${cards.fullWidth}`}>
                <div className={cards.emptyState}>Nenhuma posição pra listar ainda.</div>
              </div>
            )}
            {positions.map((group) => {
              const brokerBreakdown = groupByKey(
                group.positions,
                (p) => p.broker,
                (p) => assetLabel(displayName(p, group.type))
              )
              const assetBreakdown = groupByKey(
                group.positions,
                (p) => assetLabel(displayName(p, group.type)),
                (p) => p.broker
              )
              const Icon = group.isBroker ? Landmark : (TYPE_ICONS[group.type] ?? PieChart)
              const singleBroker = brokerBreakdown.length === 1 ? brokerBreakdown[0].label : null
              // Evolução é por grupo inteiro (todas as corretoras daquele
              // tipo somadas) — nunca precisou de corretora única pra fazer
              // sentido, e limitar a isso escondia a evolução de Renda Fixa/
              // Cripto (várias corretoras cada).
              const history = groupHistories[group.type]

              const title = BROKER_AS_LABEL_TYPES.has(group.type) && singleBroker ? singleBroker : group.type
              // Proventos vêm de verdade da Pluggy pra Ação/FII (11/09) —
              // ver fetchAndSyncDividends em pluggySync.ts. Fundo entrou
              // depois (mesmo dia): a Pluggy não manda dividendo pra esse
              // tipo, então é lançamento MANUAL (botão "+ Rendimento",
              // pedido do Luiz pro VALORA) — mas a coluna é a mesma.
              const showDividends = group.type === 'Ação' || group.type === 'FII' || group.type === 'Fundo'
              const usdTotal = groupUsdTotal(group, usdToBrl)

              return (
                <div key={group.type} className={`${cards.card} ${cards.fullWidth}`}>
                  <CardHeader icon={Icon} title={title} />
                  {/* Botão "+ Rendimento" saiu da tabela (14/09, pedido do
                      Luiz: "o botão + proventos tem que sair da tabela e ir
                      pra cima, junto com o preço, do lado direito") — a
                      Pluggy não manda dividendo pra Fundo (11/09), então
                      precisa do lançamento manual; antes ficava dentro da
                      célula "Proventos (mês)", empilhado com o valor. Só
                      aparece quando o box tem UMA posição só (é o caso real
                      hoje, VALORA) — com mais de uma, não dá pra saber qual
                      delas o botão aqui em cima representaria, então some
                      (lançar continua possível, só não tem atalho aqui). */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                    <div className={cards.heroValue} style={{ fontSize: '1.4rem' }}>
                      <Money>R$ {currency(group.total)}</Money>
                    </div>
                    {group.type === 'Fundo' && group.positions.length === 1 && (
                      <IconButton
                        size="sm"
                        variant="ghost"
                        aria-label={`Lançar rendimento de ${displayName(group.positions[0], group.type)}`}
                        onClick={() =>
                          setDividendTarget({
                            brokerId: group.positions[0].brokerId,
                            securityId: group.positions[0].securityId,
                            name: displayName(group.positions[0], group.type),
                          })
                        }
                      >
                        <Plus size={16} strokeWidth={2} />
                      </IconButton>
                    )}
                  </div>
                  {usdTotal != null && <div className={styles.cellNote}><Money>US$ {currency(usdTotal)}</Money></div>}
                  <div className={cards.chartMeta}>
                    <span>
                      {group.positions.length} posiç{group.positions.length === 1 ? 'ão' : 'ões'}
                    </span>
                  </div>

                  {/* Evolução primeiro — é a visão geral (como isso mudou no
                      tempo); a composição atual (por corretora/ativo) vem
                      depois, como detalhe. Espaçamento entre blocos sempre
                      --space-5 (24px), nunca condicional a 0 — cada bloco
                      (valor total, evolução, composição, tabela) respira
                      igual, tenha ou não o bloco anterior renderizado. */}
                  {history && history.length >= 2 && (
                    <div style={{ marginTop: 'var(--space-5)' }}>
                      <h4 className={styles.chartLabel}>Evolução</h4>
                      <SmoothLineChart
                        values={history.map((h) => h.value)}
                        labels={history.map((h) => h.label)}
                        gradientId={`history-${group.type.replace(/\s+/g, '-')}`}
                        className={cards.evolutionChart}
                      />
                    </div>
                  )}

                  {/* Por corretora: pizza, só quando tem mais de uma de
                      verdade E isso é informação real pro Luiz — Cripto fica
                      de fora porque "PHANTOM_BTC"/"PHANTOM_BASE" não são
                      corretoras distintas, é a mesma carteira dividida por
                      rede (detalhe técnico nosso, não escolha dele). */}
                  {brokerBreakdown.length > 1 && !HIDE_BROKER_BREAKDOWN_TYPES.has(group.type) && (
                    <div style={{ marginTop: 'var(--space-5)' }}>
                      <h4 className={styles.chartLabel}>Por corretora</h4>
                      <ClientPieChart data={brokerBreakdown} />
                    </div>
                  )}

                  {/* Por ativo: sempre barra vertical 100% da largura — lê
                      melhor que pizza quando tem muito ativo, e cabe mais
                      opção por ser full-width. max alto o bastante pra
                      mostrar todo mundo (a barra estreita sozinha via flex),
                      sem truncar em "Outros" à toa. */}
                  {assetBreakdown.length > 1 && (
                    <div style={{ marginTop: 'var(--space-5)' }}>
                      <h4 className={styles.chartLabel}>Por ativo</h4>
                      <VerticalBarChart data={assetBreakdown} />
                    </div>
                  )}

                  <div className={styles.tableWrap} style={{ marginTop: 'var(--space-5)' }}>
                    <table className={styles.table}>
                      {/* Conta Corrente não tem cota/preço/investido (pedido
                          do Luiz, 08/09) — colunas próprias: só saldo e
                          variação desde o mês anterior, sem fingir uma
                          rentabilidade que não existe pra dinheiro parado.
                          Corretora standalone (NOMAD, INCO — `isBroker`) TEM
                          rentabilidade, mas não tem cota/qtd./preço unitário
                          de verdade (é uma posição única por ativo, não um
                          papel com preço de mercado por cota) — mostrar "—"
                          nessas colunas só poluía a tabela sem informar nada
                          (pedido do Luiz, 11/09: "não temos campos de cotas e
                          preço unitário em Nomad, por que estamos exibindo
                          isso?"). */}
                      <thead>
                        <tr>
                          <th>Ativo</th>
                          <th>Corretora</th>
                          {group.type === 'Conta Corrente' ? (
                            <>
                              <th>Saldo</th>
                              <th>Variação (mês)</th>
                            </>
                          ) : group.isBroker ? (
                            <>
                              <th>Investido</th>
                              <th>Valor atual</th>
                              <th>Rentab.</th>
                            </>
                          ) : (
                            <>
                              {/* Fundo não mostra cota/preço unitário (14/09,
                                  pedido do Luiz: "pode ocultar as cotas e
                                  preço unit., não preciso ver isso") — menos
                                  colunas ajuda a tabela caber sem scroll
                                  horizontal, e não fazia tanto sentido pro
                                  Fundo mesmo (mesmo raciocínio já usado pra
                                  tirar essas colunas de NOMAD/INCO, 11/09). */}
                              {group.type !== 'Fundo' && (
                                <>
                                  <th>Cotas/qtd.</th>
                                  <th>Preço unit.</th>
                                </>
                              )}
                              <th>Investido</th>
                              <th>Valor atual</th>
                              <th>Rentab.</th>
                              {/* Só Ação/FII/Fundo recebem provento de
                                  verdade (11/09) — mesmo princípio de "só
                                  mostra coluna que faz sentido pra esse
                                  tipo", igual já vale pra Conta Corrente/
                                  standalone. */}
                              {showDividends && <th className={styles.thWrap}>Proventos (mês)</th>}
                              {/* Coluna PRÓPRIA pro acumulado (14/09) — antes
                                  vivia dentro da célula de "Proventos (mês)",
                                  mas são dois assuntos diferentes (o que
                                  entrou ESTE mês vs. o total histórico desde
                                  sempre); o Luiz achou confuso compartilhar
                                  a mesma coluna ("ali não faz sentido
                                  compartilhar o mesmo assunto pro mês"). Só
                                  Fundo tem essa coluna — Ação/FII já mostram
                                  o mesmo dado no hover do nome do ativo (ver
                                  `assetHoverContent`), não precisam repetir. */}
                              {group.type === 'Fundo' && <th className={styles.thWrap}>Proventos acumulados</th>}
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {group.positions.map((p, i) => (
                          <tr key={`${p.broker}-${p.name}-${i}`}>
                            <td className={styles.assetCell}>
                              <HoverCard content={assetHoverContent(p)}>
                                <span className={styles.assetName}>
                                  {displayName(p, group.type)}
                                  {p.currency === 'USD' && <span className={styles.usdTag}>USD</span>}
                                </span>
                              </HoverCard>
                            </td>
                            <td>{p.broker}</td>
                            {group.type === 'Conta Corrente' ? (
                              <>
                                <td>
                                  <Money>R$ {currency(p.marketValue)}</Money>
                                  {p.currency === 'USD' && p.fxRateToBRL && (
                                    <div className={styles.cellNote}><Money>US$ {currency(p.marketValue / p.fxRateToBRL)}</Money></div>
                                  )}
                                </td>
                                <td>
                                  <BalanceChangeBadge current={p.marketValue} previous={p.previousMarketValue} />
                                </td>
                              </>
                            ) : (
                              <>
                                {!group.isBroker && group.type !== 'Fundo' && (
                                  <>
                                    <td>{p.quantity != null ? (p.quantity % 1 === 0 ? p.quantity : p.quantity.toFixed(2)) : '—'}</td>
                                    <td>{p.unitValue != null ? <Money>{`R$ ${currency(p.unitValue)}`}</Money> : '—'}</td>
                                  </>
                                )}
                                <td>
                                  <Money>R$ {currency(p.investedAmount)}</Money>
                                  {p.currency === 'USD' && p.fxRateToBRL && (
                                    <div className={styles.cellNote}><Money>US$ {currency(p.investedAmount / p.fxRateToBRL)}</Money></div>
                                  )}
                                  {p.currency === 'BRL' && group.type === 'Cripto' && usdToBrl && (
                                    <div className={styles.cellNote}><Money>US$ {currency(p.investedAmount / usdToBrl)}</Money></div>
                                  )}
                                </td>
                                <td>
                                  <Money>R$ {currency(p.marketValue)}</Money>
                                  {p.currency === 'USD' && p.fxRateToBRL && (
                                    <div className={styles.cellNote}><Money>US$ {currency(p.marketValue / p.fxRateToBRL)}</Money></div>
                                  )}
                                  {p.currency === 'BRL' && group.type === 'Cripto' && usdToBrl && (
                                    <div className={styles.cellNote}><Money>US$ {currency(p.marketValue / usdToBrl)}</Money></div>
                                  )}
                                </td>
                                <td>
                                  <ReturnBadge invested={p.investedAmount} current={p.marketValue} />
                                </td>
                                {showDividends && (
                                  <td>
                                    {p.dividends != null ? <Money>{`R$ ${currency(p.dividends)}`}</Money> : '—'}
                                    {p.dividends != null && p.previousDividends != null && p.previousDividends > 0 && (
                                      <div className={styles.cellNote}>
                                        <MonthDelta current={p.dividends} previous={p.previousDividends} />
                                      </div>
                                    )}
                                  </td>
                                )}
                                {/* Coluna separada (14/09) — acumulado desde
                                    sempre é um assunto diferente do "entrou
                                    ESTE mês" da coluna anterior; pedido do
                                    Luiz pro VALORA ("eu só vejo o que entrou
                                    no mês, quero ver o montante que já
                                    recebi"), mas dividir em duas colunas em
                                    vez de empilhar na mesma célula ("ali não
                                    faz sentido compartilhar o mesmo assunto
                                    pro mês"). Ação/FII não têm essa coluna —
                                    o mesmo dado já aparece no hover do nome
                                    do ativo (`assetHoverContent`). */}
                                {group.type === 'Fundo' && (
                                  <td>{p.totalDividends != null && p.totalDividends > 0 ? <Money>{`R$ ${currency(p.totalDividends)}`}</Money> : '—'}</td>
                                )}
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Tela estreita: tabela vira um card por posição — mesmo
                      padrão já usado em "Comprometido em parcelas futuras"
                      no Orçamento (07/09), agora replicado aqui (pedido do
                      Luiz, 11/09: "toda célula numa table vira um card...
                      não rola termos tabela no mobile"). */}
                  <div className={styles.positionCards} style={{ marginTop: 'var(--space-5)' }}>
                    {group.positions.map((p, i) => (
                      <div key={`${p.broker}-${p.name}-${i}`} className={styles.positionCard}>
                        <div className={styles.positionCardTop}>
                          <span className={styles.assetName}>
                            {displayName(p, group.type)}
                            {p.currency === 'USD' && <span className={styles.usdTag}>USD</span>}
                          </span>
                        </div>
                        <div className={styles.positionCardRow}>
                          <span className={styles.positionCardLabel}>Corretora</span>
                          <span>{p.broker}</span>
                        </div>
                        {group.type === 'Conta Corrente' ? (
                          <>
                            <div className={styles.positionCardRow}>
                              <span className={styles.positionCardLabel}>Saldo</span>
                              <span>
                                <Money>R$ {currency(p.marketValue)}</Money>
                                {p.currency === 'USD' && p.fxRateToBRL && (
                                  <div className={styles.cellNote}><Money>US$ {currency(p.marketValue / p.fxRateToBRL)}</Money></div>
                                )}
                              </span>
                            </div>
                            <div className={styles.positionCardRow}>
                              <span className={styles.positionCardLabel}>Variação (mês)</span>
                              <BalanceChangeBadge current={p.marketValue} previous={p.previousMarketValue} />
                            </div>
                          </>
                        ) : (
                          <>
                            {!group.isBroker && group.type !== 'Fundo' && (
                              <>
                                <div className={styles.positionCardRow}>
                                  <span className={styles.positionCardLabel}>Cotas/qtd.</span>
                                  <span>{p.quantity != null ? (p.quantity % 1 === 0 ? p.quantity : p.quantity.toFixed(2)) : '—'}</span>
                                </div>
                                <div className={styles.positionCardRow}>
                                  <span className={styles.positionCardLabel}>Preço unit.</span>
                                  <span>{p.unitValue != null ? <Money>{`R$ ${currency(p.unitValue)}`}</Money> : '—'}</span>
                                </div>
                              </>
                            )}
                            <div className={styles.positionCardRow}>
                              <span className={styles.positionCardLabel}>Investido</span>
                              <span>
                                <Money>R$ {currency(p.investedAmount)}</Money>
                                {p.currency === 'USD' && p.fxRateToBRL && (
                                  <div className={styles.cellNote}><Money>US$ {currency(p.investedAmount / p.fxRateToBRL)}</Money></div>
                                )}
                                {p.currency === 'BRL' && group.type === 'Cripto' && usdToBrl && (
                                  <div className={styles.cellNote}><Money>US$ {currency(p.investedAmount / usdToBrl)}</Money></div>
                                )}
                              </span>
                            </div>
                            <div className={styles.positionCardRow}>
                              <span className={styles.positionCardLabel}>Valor atual</span>
                              <span>
                                <Money>R$ {currency(p.marketValue)}</Money>
                                {p.currency === 'USD' && p.fxRateToBRL && (
                                  <div className={styles.cellNote}><Money>US$ {currency(p.marketValue / p.fxRateToBRL)}</Money></div>
                                )}
                                {p.currency === 'BRL' && group.type === 'Cripto' && usdToBrl && (
                                  <div className={styles.cellNote}><Money>US$ {currency(p.marketValue / usdToBrl)}</Money></div>
                                )}
                              </span>
                            </div>
                            <div className={styles.positionCardRow}>
                              <span className={styles.positionCardLabel}>Rentab.</span>
                              <ReturnBadge invested={p.investedAmount} current={p.marketValue} />
                            </div>
                            {showDividends && (
                              <div className={styles.positionCardRow}>
                                <span className={styles.positionCardLabel}>Proventos (mês)</span>
                                <span>
                                  {p.dividends != null ? <Money>{`R$ ${currency(p.dividends)}`}</Money> : '—'}
                                  {p.dividends != null && p.previousDividends != null && p.previousDividends > 0 && (
                                    <div className={styles.cellNote}>
                                      <MonthDelta current={p.dividends} previous={p.previousDividends} />
                                    </div>
                                  )}
                                </span>
                              </div>
                            )}
                            {/* Linha PRÓPRIA (14/09) — mesmo motivo da coluna
                                separada na tabela desktop: acumulado desde
                                sempre é assunto diferente de "entrou este
                                mês", não deveria dividir a mesma linha. */}
                            {group.type === 'Fundo' && (
                              <div className={styles.positionCardRow}>
                                <span className={styles.positionCardLabel}>Proventos acumulados</span>
                                <span>{p.totalDividends != null && p.totalDividends > 0 ? <Money>{`R$ ${currency(p.totalDividends)}`}</Money> : '—'}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </>
        )}

        {/* ---------- Primeiro Milhão ---------- */}
          <div className={`${cards.card} ${cards.fullWidth}`}>
            <CardHeader icon={Flag} title="Primeiro Milhão" />
            <p className={styles.helperText}>
              Meta simples: quanto falta, e em quanto tempo eu chego lá se continuar do jeito que estou. O retorno usado
              na conta é a média real da minha carteira nos últimos meses — não um chute.
            </p>

            <form className={styles.targetForm} onSubmit={saveGoal}>
              <Input
                label="Meta geral (R$)"
                type="number"
                step="0.01"
                placeholder="1000000"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
              />
              <Input
                label="Quanto pretendo investir por mês (R$)"
                type="number"
                step="0.01"
                placeholder="0"
                value={contributionInput}
                onChange={(e) => setContributionInput(e.target.value)}
              />
              <button className={cards.saveBtn} type="submit" disabled={savingGoal}>
                Salvar
              </button>
            </form>

            {wealth.wealthGoal && (
              <>
                <div className={cards.dailyGoalTop} style={{ marginTop: 'var(--space-5)' }}>
                  <div>
                    <div className={cards.heroLabel}>Progresso até <Money>R$ {currency(wealth.wealthGoal.targetAmount)}</Money></div>
                    <div className={cards.heroValue}>{goalProgress.toFixed(0)}%</div>
                  </div>
                  <div className={cards.dailyGoalMeta}>
                    <span className={cards.heroLabel}>Faltam</span>
                    <span style={{ fontWeight: 600 }}>
                      <Money>R$ {currency(Math.max(0, wealth.wealthGoal.targetAmount - total))}</Money>
                    </span>
                  </div>
                </div>
                <div className={cards.progressTrack} style={{ marginTop: 'var(--space-3)' }}>
                  <div className={cards.progressFill} style={{ width: `${goalProgress}%`, background: 'var(--accent)' }} />
                </div>

                <div className={styles.returnNote}>
                  {wealth.avgMonthlyReturnPct === null ? (
                    <span>ainda não tenho pelo menos 2 meses de histórico real pra calcular o retorno da carteira</span>
                  ) : (
                    <span>
                      retorno médio real: {wealth.avgMonthlyReturnPct >= 0 ? '+' : ''}
                      {wealth.avgMonthlyReturnPct.toFixed(2)}% ao mês (~
                      {(((1 + wealth.avgMonthlyReturnPct / 100) ** 12 - 1) * 100).toFixed(1)}% ao ano), média dos
                      últimos {wealth.evolution.length} meses de dado real
                    </span>
                  )}
                </div>

                <div className={cards.chartMeta} style={{ marginTop: 'var(--space-2)' }}>
                  {wealth.projection === null && (
                    <span>
                      no ritmo atual (retorno real + aporte mensal), a meta não é alcançada nos próximos 50 anos —
                      considere aumentar o aporte mensal
                    </span>
                  )}
                  {wealth.projection && wealth.projection.monthsToGoal === 0 && <span>Meta já alcançada 🎉</span>}
                  {wealth.projection && wealth.projection.monthsToGoal > 0 && (
                    <span>
                      você chega lá em{' '}
                      {new Date(wealth.projection.projectedDate).toLocaleDateString('pt-BR', {
                        month: 'long',
                        year: 'numeric',
                      })}{' '}
                      (~{Math.floor(wealth.projection.monthsToGoal / 12)} anos e {wealth.projection.monthsToGoal % 12} meses)
                    </span>
                  )}
                </div>
              </>
            )}

            {wealth.yearlyBreakdown.length > 0 && (
              <>
                <h3 className={styles.subheading}>Projeção ano a ano</h3>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Ano</th>
                        <th>Saldo inicial</th>
                        <th>Aporte planejado</th>
                        <th>Aportado real</th>
                        <th>Saldo final</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wealth.yearlyBreakdown.map((row) => (
                        <tr key={row.year}>
                          <td>
                            {row.year}
                            {yearPeriod(row) && <span className={styles.realContributionPct}> ({yearPeriod(row)})</span>}
                          </td>
                          <td><Money>R$ {currency(row.startBalance)}</Money></td>
                          <td><Money>R$ {currency(row.contribution)}</Money></td>
                          {/* Só o ano corrente tem "real" (histórico ainda
                           * não existe pros anos futuros da projeção). O "%" é
                           * contra o planejado do início do plano até o mês
                           * consultado (`plannedSoFar`) — mesmo período do
                           * "real" (pedido do Luiz, 04/09: "eu fiz isso?"). */}
                          <td>
                            {row.realContribution != null ? (
                              <>
                                <Money>R$ {currency(row.realContribution)}</Money>
                                {row.plannedSoFar != null && row.plannedSoFar > 0 && (
                                  <span className={styles.realContributionPct}>
                                    {' '}
                                    ({((row.realContribution / row.plannedSoFar) * 100).toFixed(0)}% da meta até agora)
                                  </span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td><Money>R$ {currency(row.endBalance)}</Money></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Tela estreita: mesma conversão tabela→card das posições
                    acima (pedido do Luiz, 11/09). */}
                <div className={styles.positionCards}>
                  {wealth.yearlyBreakdown.map((row) => (
                    <div key={row.year} className={styles.positionCard}>
                      <div className={styles.positionCardTop}>
                        {row.year}
                        {yearPeriod(row) && <span className={styles.realContributionPct}> ({yearPeriod(row)})</span>}
                      </div>
                      <div className={styles.positionCardRow}>
                        <span className={styles.positionCardLabel}>Saldo inicial</span>
                        <span><Money>R$ {currency(row.startBalance)}</Money></span>
                      </div>
                      <div className={styles.positionCardRow}>
                        <span className={styles.positionCardLabel}>Aporte planejado</span>
                        <span><Money>R$ {currency(row.contribution)}</Money></span>
                      </div>
                      <div className={styles.positionCardRow}>
                        <span className={styles.positionCardLabel}>Aportado real</span>
                        <span>
                          {row.realContribution != null ? (
                            <>
                              <Money>R$ {currency(row.realContribution)}</Money>
                              {row.plannedSoFar != null && row.plannedSoFar > 0 && (
                                <span className={styles.realContributionPct}>
                                  {' '}
                                  ({((row.realContribution / row.plannedSoFar) * 100).toFixed(0)}%)
                                </span>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </span>
                      </div>
                      <div className={styles.positionCardRow}>
                        <span className={styles.positionCardLabel}>Saldo final</span>
                        <span><Money>R$ {currency(row.endBalance)}</Money></span>
                      </div>
                    </div>
                  ))}
                </div>

                <p className={styles.helperText}>
                  "Aporte planejado" é o do ano: aporte mensal × os meses do plano naquele ano. 2026 conta de setembro,
                  quando o Command OS começou; o último ano, até o mês em que bate a meta. "Aportado real" é o que entrou
                  desde o início do plano no ano, e o % compara com o planejado até o mês que você está vendo.
                </p>
              </>
            )}
          </div>
      </div>

      {/* Mesmo "+" flutuante que Projetos/Orçamento usam (pedido do Luiz,
          08/09: "usamos a mesma lógica pra outras telas") — abre a MESMA
          modal do botão "Registrar aporte" lá em cima, não um formulário
          próprio. Antes disso existia um "Adicionar posição manual" separado
          (texto livre de corretora/ativo, pedia valor investido E atual
          toda vez, sobrescrevia se usado 2x no mês) — 100% redundante com
          "Registrar aporte" (que já escolhe corretora/ativo existente ou
          novo, soma em vez de substituir, e já cadastra o valor atual = valor
          investido na primeira vez) + "Atualizar posições" em Configurações
          (que cuida do valor atual depois, mês a mês). Removido. */}
      <button className={cards.fab} aria-label="Registrar aporte" onClick={() => setShowContributionModal(true)}>
        <Plus size={22} strokeWidth={2} />
      </button>
    </div>
  )
}
