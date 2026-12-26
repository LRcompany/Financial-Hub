import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { DataHealthPanel } from '../components/DataHealthPanel'
import { PluggyConnect } from 'pluggy-connect-sdk'
import { Plus, RefreshCw, Landmark, Target, PencilLine, Archive, ArchiveRestore } from 'lucide-react'
import { api, type Broker, type DailyGoalEntry } from '../lib/api'
import { CardHeader } from '../components/CardHeader'
import { Input } from '../components/Input'
import { ManualPositionsModal } from '../components/ManualPositionsModal'
import { CategoryManager } from '../components/CategoryManager'
import { SecuritySettings } from '../components/SecuritySettings'
import { MonthlyReport } from '../components/MonthlyReport'
import { currency } from '../lib/format'
import { Money } from '../components/Money'
import cards from '../styles/cards.module.css'
import styles from './Settings.module.css'

// Corretoras sem sync automático onde o Luiz atualiza o valor olhando o app
// dele mesmo, mês a mês, num popup — não tem extrato/PDF nem parser aqui.
const MANUAL_POSITION_BROKERS = new Set(['NOMAD', 'INCO', 'WISE'])

function formatLastSync(iso: string | null) {
  if (!iso) return 'nunca sincronizado'
  return `sincronizado ${new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })
}

function formatMonth(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })
}

export function Settings() {
  const [brokers, setBrokers] = useState<Broker[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [archiveErrorId, setArchiveErrorId] = useState<{ id: string; message: string } | null>(null)
  const [positionsTarget, setPositionsTarget] = useState<{ id: string; name: string } | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  // Link com âncora (/configuracoes#saude-dos-dados, #conexoes) rola até a
  // seção — a navegação do React Router não faz isso sozinha.
  const { hash } = useLocation()
  useEffect(() => {
    if (!hash) return
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
    return () => clearTimeout(t)
  }, [hash])

  const [dailyGoals, setDailyGoals] = useState<DailyGoalEntry[]>([])
  const [dailyGoalInput, setDailyGoalInput] = useState('')
  const [savingGoal, setSavingGoal] = useState(false)
  // "Atualizar tudo" (14/09, pedido do Luiz: "não gostei de termos botões
  // de atualização em lugares diferentes... centralizar tudo em
  // configurações") — um clique só sincroniza posição + transação de todo
  // banco conectado, no lugar do antigo "Atualizar transações" que morava
  // em Orçamento (sync diferente, botão separado, confuso).
  const [syncingAll, setSyncingAll] = useState(false)
  const [syncAllError, setSyncAllError] = useState<string | null>(null)

  function loadBrokers() {
    api.brokers().then(setBrokers).catch(() => setError('Não consegui falar com o backend ainda.'))
  }

  function loadDailyGoals() {
    api.dailyGoalHistory().then(setDailyGoals).catch(() => {})
  }

  useEffect(() => {
    loadBrokers()
    loadDailyGoals()
  }, [])

  // Abre o widget oficial da Pluggy — o login bancário (senha, MFA) acontece
  // inteiramente dentro do iframe deles, nunca passa por aqui.
  async function openWidget(itemId?: string) {
    setError(null)
    try {
      const { accessToken } = await api.pluggyConnectToken(itemId)
      const widget = new PluggyConnect({
        connectToken: accessToken,
        updateItem: itemId,
        includeSandbox: false,
        onSuccess: async ({ item }) => {
          await api.linkPluggyBroker(item.id, item.connector.name)
          loadBrokers()
        },
        onError: (err) => setError(`Falha na conexão: ${err.message}`),
      })
      widget.init()
    } catch (err) {
      setError(`Não consegui iniciar a conexão: ${(err as Error).message}`)
    }
  }

  async function syncNow(broker: Broker) {
    setBusyId(broker.id)
    setError(null)
    try {
      await api.syncBroker(broker.id)
      loadBrokers()
    } catch (err) {
      setError(`Falha ao sincronizar ${broker.name}: ${(err as Error).message}`)
    } finally {
      setBusyId(null)
    }
  }

  // Um clique sincroniza TODO banco conectado (posições + transações) — em
  // sequência, não em paralelo, pra não estourar limite de taxa da Pluggy
  // nem misturar erro de um banco com o de outro. Erro num banco não trava
  // os demais; a mensagem final lista só quem falhou.
  async function syncAllNow() {
    setSyncingAll(true)
    setSyncAllError(null)
    const failed: string[] = []
    for (const broker of activeBrokers) {
      if (broker.dataSource !== 'pluggy' && broker.dataSource !== 'onchain_query') continue
      try {
        await api.syncBroker(broker.id)
      } catch {
        failed.push(broker.name)
      }
    }
    loadBrokers()
    if (failed.length > 0) setSyncAllError(`Não consegui sincronizar: ${failed.join(', ')}.`)
    setSyncingAll(false)
  }

  async function toggleArchive(broker: Broker) {
    setBusyId(broker.id)
    setArchiveErrorId(null)
    try {
      if (broker.archivedAt) {
        await api.unarchiveBroker(broker.id)
      } else {
        await api.archiveBroker(broker.id)
      }
      loadBrokers()
    } catch (err) {
      setArchiveErrorId({ id: broker.id, message: (err as Error).message })
    } finally {
      setBusyId(null)
    }
  }

  async function saveDailyGoal(e: React.FormEvent) {
    e.preventDefault()
    const amount = Number(dailyGoalInput)
    if (!amount || amount <= 0) return
    setSavingGoal(true)
    try {
      await api.setDailyGoal(amount)
      setDailyGoalInput('')
      loadDailyGoals()
    } finally {
      setSavingGoal(false)
    }
  }

  const currentGoal = dailyGoals[0] ?? null
  const activeBrokers = brokers.filter((b) => !b.archivedAt)
  const archivedBrokers = brokers.filter((b) => b.archivedAt)

  return (
    <div className={cards.page}>
      <h1 className={cards.pageTitle}>Configurações</h1>

      {/* ---------- Relatório mensal ---------- */}
      {/* ---------- Saúde dos dados (27/10) ---------- */}
      <section id="saude-dos-dados">
        <h2 className={cards.sectionTitle}>Saúde dos dados</h2>
        <DataHealthPanel />
      </section>

      <section id="relatorio-mensal">
        <h2 className={cards.sectionTitle}>Relatório mensal</h2>
        <MonthlyReport />
      </section>

      {/* ---------- Segurança ---------- */}
      <section>
        <h2 className={cards.sectionTitle}>Segurança</h2>
        <SecuritySettings />
      </section>

      {/* ---------- Variáveis fixas ---------- */}
      <section>
        <h2 className={cards.sectionTitle}>Variáveis fixas</h2>
        <div className={cards.card}>
          <CardHeader icon={Target} title="Meta diária de gasto" />
          <p className={styles.helperText}>
            A meta nova vale para o mês inteiro em que você mudou, inclusive os dias que já passaram. Os meses
            anteriores continuam com a meta deles.
          </p>

          <div className={styles.currentGoal}>
            <span className={cards.heroLabel}>Vigente desde {currentGoal ? formatMonth(currentGoal.effectiveFrom) : '—'}</span>
            <span className={cards.heroValue} style={{ fontSize: '1.4rem' }}>
              {currentGoal ? <Money>{`R$ ${currency(currentGoal.amount)}`}</Money> : 'não definida'}
            </span>
          </div>

          <form className={styles.inlineForm} onSubmit={saveDailyGoal}>
            <Input
              type="number"
              step="0.01"
              placeholder="Nova meta diária (R$)"
              value={dailyGoalInput}
              onChange={(e) => setDailyGoalInput(e.target.value)}
            />
            <button className={cards.saveBtn} type="submit" disabled={savingGoal}>
              Salvar para este mês
            </button>
          </form>

          {dailyGoals.length > 1 && (
            <>
              <h3 className={styles.subheading}>Histórico</h3>
              <div className={styles.historyList}>
                {dailyGoals.map((g) => (
                  <div key={g.id} className={styles.historyRow}>
                    <span><Money>R$ {currency(g.amount)}</Money></span>
                    <span className={cards.heroLabel}>desde {formatMonth(g.effectiveFrom)} (mudou em {formatDate(g.effectiveFrom)})</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* ---------- Categorias ---------- */}
      {/* CategoryManager já vem com seu próprio cards.card + CardHeader
          (11/09) — sem <h2> duplicado aqui, mesmo padrão de "Variáveis
          fixas" logo acima (que também não repete título fora do card). */}
      <section>
        <CategoryManager />
      </section>

      {/* ---------- Conexões ---------- */}
      <section id="conexoes">
        <h2 className={cards.sectionTitle}>Conexões</h2>
        <div className={styles.headerRow}>
          {/* Único botão de "atualizar tudo" do app (14/09) — sincroniza
              posição + transação (cartão/Pix/boleto) de cada banco
              conectado, um de cada vez. Antes existia um "Atualizar
              transações" separado em Orçamento fazendo só metade disso;
              agora só existe aqui. */}
          <button className={styles.actionBtn} onClick={syncAllNow} disabled={syncingAll || activeBrokers.length === 0}>
            <RefreshCw size={13} strokeWidth={2} className={syncingAll ? styles.spinning : ''} />
            {syncingAll ? 'Sincronizando tudo...' : 'Atualizar tudo'}
          </button>
          <button className={styles.connectBtn} onClick={() => openWidget()}>
            <Plus size={14} strokeWidth={2} />
            Conectar banco
          </button>
        </div>

        {syncAllError && <div className={styles.error}>{syncAllError}</div>}
        {error && <div className={styles.error}>{error}</div>}

        {activeBrokers.length === 0 && !error && (
          <div className={cards.emptyState}>Nenhum banco conectado ainda — clique em "Conectar banco" pra começar.</div>
        )}

        <div className={styles.list}>
          {activeBrokers.map((broker) => {
            const canUpdatePositions = MANUAL_POSITION_BROKERS.has(broker.name)
            const archiveError = archiveErrorId?.id === broker.id ? archiveErrorId.message : null
            return (
              <div key={broker.id} className={styles.row}>
                <div className={styles.rowIcon}>
                  <Landmark size={18} strokeWidth={2} />
                </div>
                <div className={styles.rowBody}>
                  <div className={styles.rowName}>{broker.name}</div>
                  <div className={styles.rowMeta}>{formatLastSync(broker.lastSyncedAt)}</div>
                  {archiveError && <div className={styles.error} style={{ marginTop: 6 }}>{archiveError}</div>}
                </div>
                <div className={styles.rowActions}>
                  {broker.dataSource === 'pluggy' && (
                    <>
                      <button className={styles.actionBtn} onClick={() => syncNow(broker)} disabled={busyId === broker.id}>
                        <RefreshCw size={13} strokeWidth={2} className={busyId === broker.id ? styles.spinning : ''} />
                        Sincronizar
                      </button>
                      <button className={styles.actionBtn} onClick={() => openWidget(broker.pluggyConnectorId ?? undefined)}>
                        Reconectar
                      </button>
                    </>
                  )}
                  {broker.dataSource === 'onchain_query' && (
                    <button className={styles.actionBtn} onClick={() => syncNow(broker)} disabled={busyId === broker.id}>
                      <RefreshCw size={13} strokeWidth={2} className={busyId === broker.id ? styles.spinning : ''} />
                      Sincronizar
                    </button>
                  )}
                  {canUpdatePositions && (
                    <button className={styles.actionBtn} onClick={() => setPositionsTarget({ id: broker.id, name: broker.name })}>
                      <PencilLine size={13} strokeWidth={2} />
                      Atualizar posições
                    </button>
                  )}
                  <button className={styles.actionBtn} onClick={() => toggleArchive(broker)} disabled={busyId === broker.id}>
                    <Archive size={13} strokeWidth={2} />
                    Arquivar
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {archivedBrokers.length > 0 && (
          <>
            <button className={styles.showArchivedBtn} onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? 'Ocultar' : 'Mostrar'} arquivadas ({archivedBrokers.length})
            </button>
            {showArchived && (
              <>
                <p className={styles.helperText}>
                  Fora do Patrimônio, da fatura de cartão e do sync automático — o histórico continua guardado, é só desarquivar pra voltar.
                </p>
                <div className={styles.list}>
                  {archivedBrokers.map((broker) => {
                    const archiveError = archiveErrorId?.id === broker.id ? archiveErrorId.message : null
                    return (
                      <div key={broker.id} className={`${styles.row} ${styles.rowArchived}`}>
                        <div className={styles.rowIcon}>
                          <Landmark size={18} strokeWidth={2} />
                        </div>
                        <div className={styles.rowBody}>
                          <div className={styles.rowName}>{broker.name}</div>
                          <div className={styles.rowMeta}>arquivada {broker.archivedAt ? formatDate(broker.archivedAt) : ''}</div>
                          {archiveError && <div className={styles.error} style={{ marginTop: 6 }}>{archiveError}</div>}
                        </div>
                        <div className={styles.rowActions}>
                          <button className={styles.actionBtn} onClick={() => toggleArchive(broker)} disabled={busyId === broker.id}>
                            <ArchiveRestore size={13} strokeWidth={2} />
                            Desarquivar
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}
      </section>

      {positionsTarget && (
        <ManualPositionsModal
          brokerId={positionsTarget.id}
          brokerName={positionsTarget.name}
          onClose={() => setPositionsTarget(null)}
          onSaved={() => {
            setPositionsTarget(null)
            loadBrokers()
          }}
        />
      )}
    </div>
  )
}
