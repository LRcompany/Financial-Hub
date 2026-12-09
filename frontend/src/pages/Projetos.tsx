import { useEffect, useState, type FormEvent } from 'react'
import {
  PieChart,
  TrendingDown,
  TrendingUp,
  Plus,
  ChevronDown,
  ChevronRight,
  Trash2,
  Receipt,
  Users,
  LineChart,
  Pause,
  Play,
  CheckCircle2,
  RotateCcw,
  Ban,
  Pencil,
} from 'lucide-react'
import {
  api,
  type ProjectsSummary,
  type ProjectListItem,
  type ProjectDetail,
  type Client,
  type Supplier,
  type TaxPayment,
} from '../lib/api'
import { CardHeader } from '../components/CardHeader'
import { ClientPieChart } from '../components/ClientPieChart'
import { SmoothLineChart } from '../components/SmoothLineChart'
import { MonthDelta } from '../components/MonthDelta'
import { Input } from '../components/Input'
import { Select } from '../components/Select'
import { IconButton } from '../components/IconButton'
import { Money } from '../components/Money'
import { ModalShell } from '../components/ModalShell'
import { currency, currencySymbol } from '../lib/format'
import { MonthNavigator } from '../components/MonthNavigator'
import { PlannedValue } from '../components/SpentPlannedValue'
import cards from '../styles/cards.module.css'
import styles from './Projetos.module.css'

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })
}

const STATUS_LABEL: Record<string, string> = {
  em_andamento: 'Em andamento',
  finalizado: 'Finalizado',
  pausado: 'Pausado',
  cancelado: 'Cancelado',
}

const NEW_CLIENT = '__new__'
const NEW_SUPPLIER = '__new__'

const MONTH_NAMES_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

export function Projetos() {
  // Mês consultado (02/10, pedido do Luiz: "pode mostrar o mês anterior em
  // projetos... não podemos perder o histórico das coisas"). Muda o que é
  // do mês/ano (recebido no mês, no ano, média, gráfico por mês, a receber
  // no fim do mês); os totais gerais e a lista de projetos são de sempre.
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [year, setYear] = useState(now.getFullYear())
  const isCurrentMonth = month === now.getMonth() + 1 && year === now.getFullYear()
  const [summary, setSummary] = useState<ProjectsSummary | null>(null)
  const [projects, setProjects] = useState<ProjectListItem[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [taxPayments, setTaxPayments] = useState<TaxPayment[]>([])
  const [error, setError] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showNewProject, setShowNewProject] = useState(false)
  const [showNewTax, setShowNewTax] = useState(false)

  function load() {
    Promise.all([api.projectsSummary({ month, year }), api.projects(), api.clients(), api.suppliers(), api.taxPayments()])
      .then(([s, p, c, sup, tax]) => {
        setSummary(s)
        setProjects(p)
        setClients(c)
        setSuppliers(sup)
        setTaxPayments(tax)
        setError(false)
      })
      .catch(() => setError(true))
  }

  useEffect(load, [month, year])

  // Projetos do ANO escolhido (13/11). Luiz: "o sistema usa como base o ano"
  // e "se o projeto foi RECEBIDO em 2026, faz sentido manter e mostrar ele".
  // Entra no ano quem começou nele, quem recebeu dinheiro nele, e — no ano
  // atual — quem ainda está em aberto com saldo a receber.
  const projectsOfYear = projects.filter(
    (p) =>
      new Date(p.startDate).getUTCFullYear() === year ||
      p.receiptYears.includes(year) ||
      (year === now.getFullYear() && p.status === 'em_andamento' && p.remaining > 0),
  )

  if (error) return <div className={cards.emptyState}>Não consegui falar com o backend ainda.</div>
  if (!summary) return null

  return (
    <div className={cards.page}>
      <div className={styles.titleRow}>
        <h1 className={cards.pageTitle}>Projetos</h1>
        <MonthNavigator
          month={month}
          year={year}
          allowFuture={false}
          onChange={(m, y) => {
            setMonth(m)
            setYear(y)
          }}
        />
      </div>

      {/* ---------- Visão Geral ---------- */}
      <section>
        <h2 className={cards.sectionTitle}>Visão Geral</h2>
        <div className={cards.grid}>
          <div className={`${cards.card} ${cards.fullWidth}`}>
            <CardHeader icon={LineChart} title="Resumo" />
            <div className={cards.statGrid}>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Receita bruta</span>
                <span className={cards.statTileValue}><Money>R$ {currency(summary.grossRevenue)}</Money></span>
              </div>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Imposto previsto</span>
                <span className={cards.statTileValue}><Money>R$ {currency(summary.taxEstimatedTotal)}</Money></span>
                {summary.hasEstimatedTax && <span className={styles.pendingNote}>inclui estimativa de 6% até o DAS real chegar</span>}
              </div>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Imposto pago</span>
                <span className={cards.statTileValue}><Money>R$ {currency(summary.taxPaidTotal)}</Money></span>
              </div>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Receita líquida</span>
                <span className={cards.statTileValue}><Money>R$ {currency(summary.netRevenue)}</Money></span>
              </div>
            </div>
            <div className={cards.statGrid} style={{ marginTop: 'var(--space-3)' }}>
              <div className={cards.statTile}>
                <span className={cards.heroLabel} title={summary.last12MissingMonths.length > 0 ? `Soma ÷ 12 — ${summary.last12MissingMonths.join(', ')} sem dado` : 'Soma dos últimos 12 meses ÷ 12'}>
                  Média dos últimos 12 meses{summary.last12MissingMonths.length > 0 && ` (${summary.last12MissingMonths.join(', ')} sem dado)`}
                </span>
                <span className={cards.statTileValue}><Money>R$ {currency(summary.avgMonthlyLast12)}</Money></span>
              </div>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Dias trabalhados</span>
                <span className={cards.statTileValue}>{summary.totalDaysWorked}</span>
              </div>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Projetos finalizados</span>
                <span className={cards.statTileValue}>{summary.finalizedCount}</span>
              </div>
              <div className={cards.statTile}>
                <span className={cards.heroLabel}>Projetos em aberto</span>
                <span className={cards.statTileValue}>{summary.openCount}</span>
              </div>
            </div>
            <div className={cards.chartMeta} style={{ marginTop: 'var(--space-3)' }}>
              <span>Recebido por mês</span>
            </div>
            <SmoothLineChart
              values={summary.monthlyReceived.map((m) => m.value)}
              labels={summary.monthlyReceived.map((m) => m.label)}
              gradientId="projetosMonthlyReceivedGradient"
              className={cards.evolutionChart}
            />
          </div>

          <div className={cards.card}>
            <CardHeader icon={TrendingUp} title="Total de entradas" />
            <div className={styles.statRow}>
              <span className={cards.heroLabel}>{isCurrentMonth ? 'Recebido este mês' : `Recebido em ${MONTH_NAMES_FULL[month - 1]}`}</span>
              <span className={styles.statValueWithDelta}>
                <span className={cards.statValue}><Money>R$ {currency(summary.receivedThisMonth)}</Money></span>
                <MonthDelta current={summary.receivedThisMonth} previous={summary.receivedLastMonth} />
              </span>
            </div>
            <div className={styles.statRow}>
              <span className={cards.heroLabel}>Recebido em {year}</span>
              <span className={cards.statValue}><Money>R$ {currency(summary.receivedThisYear)}</Money></span>
            </div>
            <div className={styles.statRow}>
              <span className={cards.heroLabel}>{isCurrentMonth ? 'Total a receber' : `A receber no fim de ${MONTH_NAMES_FULL[month - 1]}`}</span>
              <span className={cards.statValue}><Money>R$ {currency(summary.outstanding)}</Money></span>
            </div>
          </div>

          <div className={cards.card}>
            <CardHeader icon={TrendingDown} title="Total de saídas" />
            <div className={styles.statRow}>
              <span className={cards.heroLabel}>Imposto pago (ano)</span>
              <span className={cards.statValue}><Money>R$ {currency(summary.taxPaidThisYear)}</Money></span>
            </div>
            <div className={styles.statRow}>
              <span className={cards.heroLabel}>Fornecedores pago</span>
              <span className={cards.statValue}><Money>R$ {currency(summary.supplierPaid)}</Money></span>
            </div>
            <div className={styles.statRow}>
              <span className={cards.heroLabel}>Total a pagar (fornecedor)</span>
              <span className={cards.statValue}><Money>R$ {currency(summary.supplierOutstanding)}</Money></span>
            </div>
          </div>

          <div className={`${cards.card} ${cards.fullWidth}`}>
            <CardHeader icon={PieChart} title="Ganhos totais por cliente" />
            {summary.clientContractValue.length > 0 ? (
              <ClientPieChart data={summary.clientContractValue} />
            ) : (
              <div className={cards.emptyState}>Nenhum projeto cadastrado ainda.</div>
            )}
          </div>
        </div>
      </section>

      {/* ---------- Projetos ---------- */}
      <section>
        <div className={styles.sectionHeaderRow}>
          <h2 className={cards.sectionTitle}>Projetos</h2>
          <button className={styles.addBtn} onClick={() => setShowNewProject((v) => !v)}>
            <Plus size={14} strokeWidth={2} />
            Novo projeto
          </button>
        </div>

        {showNewProject && (
          <NewProjectForm
            clients={clients}
            onCancel={() => setShowNewProject(false)}
            onSaved={() => {
              setShowNewProject(false)
              load()
            }}
          />
        )}

        {projects.length === 0 && !showNewProject && (
          <div className={cards.emptyState}>Nenhum projeto cadastrado ainda — clique em "Novo projeto" pra começar.</div>
        )}
        {projects.length > 0 && projectsOfYear.length === 0 && !showNewProject && (
          <div className={cards.emptyState}>Nenhum projeto começado ou recebido em {year}.</div>
        )}

        <div className={styles.projectList}>
          {projectsOfYear.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              clients={clients}
              suppliers={suppliers}
              expanded={expandedId === p.id}
              onToggle={() => setExpandedId(expandedId === p.id ? null : p.id)}
              onChanged={load}
            />
          ))}
        </div>
      </section>

      {/* ---------- Impostos (DAS) ---------- */}
      <section>
        <div className={styles.sectionHeaderRow}>
          <h2 className={cards.sectionTitle}>Impostos (DAS)</h2>
          <button className={styles.addBtn} onClick={() => setShowNewTax(true)}>
            <Plus size={14} strokeWidth={2} />
            Registrar DAS
          </button>
        </div>
        <p className={styles.helperText}>
          Um DAS por mês de competência — o valor é rateado entre os projetos que faturaram naquele mês (só isso
          resolve o imposto de projeto de cliente estrangeiro, que é variável e só se sabe no boleto).
        </p>

        {showNewTax && (
          <NewTaxPaymentModal onClose={() => setShowNewTax(false)} onSaved={() => { setShowNewTax(false); load() }} />
        )}

        {taxPayments.length === 0 && <div className={cards.emptyState}>Nenhum DAS registrado ainda.</div>}

        {taxPayments.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Competência</th>
                  <th>Faturamento do mês</th>
                  <th>Valor pago (real)</th>
                  <th>Alíquota efetiva</th>
                  <th>Data pgto.</th>
                </tr>
              </thead>
              <tbody>
                {taxPayments.map((t) => (
                  <tr key={t.id}>
                    <td>
                      {String(t.competenceMonth).padStart(2, '0')}/{t.competenceYear}
                    </td>
                    <td><Money>R$ {currency(t.totalRevenue)}</Money></td>
                    <td><Money>R$ {currency(t.amountPaid)}</Money></td>
                    <td>{t.totalRevenue > 0 ? ((t.amountPaid / t.totalRevenue) * 100).toFixed(2) : '0,00'}%</td>
                    <td>{formatDate(t.paymentDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Tela estreita: mesma conversão tabela→card do resto do app
                (pedido do Luiz, 11/09). */}
            <div className={styles.taxCards}>
              {taxPayments.map((t) => (
                <div key={t.id} className={styles.taxCard}>
                  <div className={styles.taxCardTop}>
                    {String(t.competenceMonth).padStart(2, '0')}/{t.competenceYear}
                  </div>
                  <div className={styles.taxCardRow}>
                    <span className={styles.taxCardLabel}>Faturamento do mês</span>
                    <span><Money>R$ {currency(t.totalRevenue)}</Money></span>
                  </div>
                  <div className={styles.taxCardRow}>
                    <span className={styles.taxCardLabel}>Valor pago (real)</span>
                    <span><Money>R$ {currency(t.amountPaid)}</Money></span>
                  </div>
                  <div className={styles.taxCardRow}>
                    <span className={styles.taxCardLabel}>Alíquota efetiva</span>
                    <span>{t.totalRevenue > 0 ? ((t.amountPaid / t.totalRevenue) * 100).toFixed(2) : '0,00'}%</span>
                  </div>
                  <div className={styles.taxCardRow}>
                    <span className={styles.taxCardLabel}>Data pgto.</span>
                    <span>{formatDate(t.paymentDate)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

// ---------- Novo projeto / editar projeto ----------

/** Mesmo formulário pra criar e editar (01/12, Luiz: "me coloca a opção de
 * editar ele, às vezes os valores mudam"). Com `project`, abre preenchido e
 * salva por cima (PUT); recebimentos já lançados não mudam. */
function NewProjectForm({
  clients,
  project,
  onCancel,
  onSaved,
}: {
  clients: Client[]
  project?: ProjectListItem
  onCancel: () => void
  onSaved: () => void
}) {
  const editing = !!project
  const [clientChoice, setClientChoice] = useState(project?.client.id ?? clients[0]?.id ?? NEW_CLIENT)
  const [newClientName, setNewClientName] = useState('')
  const [newClientForeign, setNewClientForeign] = useState(false)
  const [name, setName] = useState(project?.name ?? '')
  const [startDate, setStartDate] = useState(project?.startDate.slice(0, 10) ?? '')
  const [endDate, setEndDate] = useState(project?.endDate?.slice(0, 10) ?? '')
  const [contractValue, setContractValue] = useState(project ? String(project.contractValue) : '')
  const [hasInvoice, setHasInvoice] = useState(project?.hasInvoice ?? true)
  const [installmentCount, setInstallmentCount] = useState(String(project?.installmentCount ?? 1))
  const [contractValueForeign, setContractValueForeign] = useState(project?.contractValueForeign != null ? String(project.contractValueForeign) : '')
  const [contractCurrency, setContractCurrency] = useState<'USD' | 'EUR'>(project?.currency === 'EUR' ? 'EUR' : 'USD')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Contrato em moeda estrangeira (07/09) — só faz sentido oferecer quando o
  // cliente (existente ou novo) já está marcado como estrangeiro. Valor em
  // R$ continua obrigatório sempre (alimenta DAS/receita/"a receber"); o
  // valor em USD é adicional, só pra "progresso do contrato" bater exato.
  const selectedClientForeign = clients.find((c) => c.id === clientChoice)?.isForeign ?? false
  const isForeignClient = clientChoice === NEW_CLIENT ? newClientForeign : selectedClientForeign

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    // Diz O QUE falta (22/10, Luiz: "por que não consigo adicionar um novo
    // projeto?") — antes o Salvar voltava em silêncio com campo vazio. Em
    // contrato estrangeiro basta o valor em US$/€ (o R$ sai do câmbio de hoje).
    const hasValue = !!contractValue || (isForeignClient && !!contractValueForeign)
    const missing = [!name.trim() && 'nome do projeto', !startDate && 'início', !hasValue && (isForeignClient ? `valor (R$ ou ${currencySymbol(contractCurrency)})` : 'valor do projeto')].filter(Boolean)
    if (missing.length > 0) {
      setError(`Preencha: ${missing.join(', ')}.`)
      return
    }
    setSaving(true)
    setError(null)
    try {
      // Só US$/€ preenchido: estima o R$ pelo câmbio de hoje — num contrato
      // estrangeiro o R$ já é estimativa e vira o recebido real quando o
      // projeto fecha (ver `projectClosure` no backend).
      let brlValue = Number(contractValue)
      if (!contractValue && isForeignClient && contractValueForeign) {
        const { rate } = await api.fxRate(contractCurrency)
        brlValue = Math.round(Number(contractValueForeign) * rate * 100) / 100
      }
      let clientId = clientChoice
      if (clientChoice === NEW_CLIENT) {
        if (!newClientName.trim()) {
          setError('Digite o nome do cliente novo.')
          setSaving(false)
          return
        }
        const client = await api.createClient({ name: newClientName.trim(), isForeign: newClientForeign })
        clientId = client.id
      }
      const input = {
        clientId,
        name: name.trim(),
        startDate,
        endDate: endDate || null,
        contractValue: brlValue,
        hasInvoice,
        installmentCount: Number(installmentCount) || 1,
        contractValueForeign: isForeignClient && contractValueForeign ? Number(contractValueForeign) : null,
        currency: isForeignClient && contractValueForeign ? contractCurrency : null,
      }
      if (project) await api.updateProject(project.id, input)
      else await api.createProject(input)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title={editing ? 'Editar projeto' : 'Novo projeto'}
      subtitle={editing ? 'Recebimentos já lançados não mudam.' : undefined}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className={styles.cancelBtn} onClick={onCancel} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="new-project-form" className={cards.saveBtn} disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </>
      }
    >
      <form id="new-project-form" className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.formRow}>
          <Select label="Cliente" value={clientChoice} onChange={(e) => setClientChoice(e.target.value)}>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={NEW_CLIENT}>+ Novo cliente</option>
          </Select>
          {clientChoice === NEW_CLIENT && (
            <>
              <Input label="Nome do cliente" value={newClientName} onChange={(e) => setNewClientName(e.target.value)} />
              <label className={styles.checkboxLabel}>
                <input type="checkbox" checked={newClientForeign} onChange={(e) => setNewClientForeign(e.target.checked)} />
                Cliente estrangeiro (DAS variável)
              </label>
            </>
          )}
        </div>
        <div className={styles.formRow}>
          <Input label="Nome do projeto" value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Início" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <Input label="Fim (opcional)" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <div className={styles.formRow}>
          <Input
            label={isForeignClient ? 'Valor estimado (R$)' : 'Valor do projeto (R$)'}
            type="number"
            step="0.01"
            value={contractValue}
            onChange={(e) => setContractValue(e.target.value)}
            placeholder={isForeignClient ? 'Vazio = câmbio de hoje' : undefined}
          />
          <Input label="Nº de parcelas" type="number" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} />
          <label className={styles.checkboxLabel}>
            <input type="checkbox" checked={hasInvoice} onChange={(e) => setHasInvoice(e.target.checked)} />
            Com nota fiscal
          </label>
        </div>
        {isForeignClient && (
          <div className={styles.formRow}>
            {/* EUR entrou em 04/11 ("às vezes eu recebo em projetos da gringa em EUR"). */}
            <Select label="Moeda do contrato" value={contractCurrency} onChange={(e) => setContractCurrency(e.target.value as 'USD' | 'EUR')}>
              <option value="USD">Dólar (US$)</option>
              <option value="EUR">Euro (€)</option>
            </Select>
            <Input
              label={`Valor real do contrato (${currencySymbol(contractCurrency)})`}
              type="number"
              step="0.01"
              value={contractValueForeign}
              onChange={(e) => setContractValueForeign(e.target.value)}
              placeholder="Ex: 9400"
            />
            <p className={styles.helperText}>
              O projeto fecha quando o recebido em {currencySymbol(contractCurrency)} chega a este valor. Se deixar o valor em R$ vazio, ele é estimado
              pelo câmbio de hoje; quando o projeto fechar, vira o que realmente caiu na conta.
            </p>
          </div>
        )}
        {error && <p className={styles.error}>{error}</p>}
      </form>
    </ModalShell>
  )
}

// ---------- Card de projeto (linha + detalhe expansível) ----------

function ProjectCard({
  project,
  clients,
  suppliers,
  expanded,
  onToggle,
  onChanged,
}: {
  project: ProjectListItem
  clients: Client[]
  suppliers: Supplier[]
  expanded: boolean
  onToggle: () => void
  onChanged: () => void
}) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [editing, setEditing] = useState(false)

  function loadDetail() {
    setLoadingDetail(true)
    api
      .project(project.id)
      .then(setDetail)
      .finally(() => setLoadingDetail(false))
  }

  useEffect(() => {
    if (expanded && !detail) loadDetail()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded])

  async function changeStatus(status: 'em_andamento' | 'pausado' | 'cancelado') {
    await api.updateProject(project.id, { status })
    onChanged()
  }

  // Finalizar/reabrir à mão (06/10, pedido do Luiz: "deixa o botão manual
  // caso aconteça do cliente pagar a menos ou a mais"). Contrato em dólar
  // não precisa: fecha sozinho quando o recebido em dólar bate o combinado.
  // Excluir de vez (13/10) — só sem recebimento e sem pagamento a
  // fornecedor; com histórico, o projeto só pode ser cancelado.
  const canDelete = project.received === 0 && project.supplierPaid === 0
  async function deleteProject() {
    if (!confirm(`Excluir "${project.name}" de vez? Não dá pra desfazer.`)) return
    await api.deleteProject(project.id)
    onChanged()
  }

  async function setClosedManually(closed: boolean) {
    await api.updateProject(project.id, { closedManually: closed })
    onChanged()
  }

  // Diferença entre o que caiu na conta e o contrato em BRL, quando fechado
  // — informativa, nunca "falta receber".
  const hasDifference = project.status === 'finalizado' && Math.abs(project.difference) >= 0.01
  const differenceLabel =
    project.closedBy === 'currency' ? 'variação cambial' : project.closedBy === 'manual' ? 'diferença acordada' : 'recebido a mais'
  const differenceValue = `${project.difference < 0 ? '−' : '+'}R$ ${currency(Math.abs(project.difference))}`

  const statusClass =
    project.status === 'finalizado' ? styles.statusFinalizado : project.status === 'cancelado' ? styles.statusCancelado : project.status === 'pausado' ? styles.statusPausado : styles.statusAndamento

  // Ações de status ficam visíveis na lista (sem precisar expandir) — só faz
  // sentido pra projeto ainda ativo (em andamento ou pausado).
  const isActive = project.status === 'em_andamento' || project.status === 'pausado'

  return (
    <div className={`${cards.card} ${project.status === 'finalizado' ? styles.cardFinalizado : ''}`}>
      {editing && (
        <NewProjectForm
          clients={clients}
          project={project}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            setDetail(null)
            onChanged()
          }}
        />
      )}
      <div className={styles.projectHeaderRow} onClick={onToggle}>
        {expanded ? <ChevronDown size={16} strokeWidth={2} /> : <ChevronRight size={16} strokeWidth={2} />}
        <div className={styles.projectHeaderBody}>
          <div className={styles.projectHeaderTop}>
            <span className={styles.projectHeaderTitle}>
              <span className={styles.projectName}>{project.client.name}</span>
              <span className={styles.projectNameSep}>•</span>
              <span className={styles.projectNameSecondary}>{project.name}</span>
            </span>
            <div className={styles.projectHeaderActions} onClick={(e) => e.stopPropagation()}>
              <span className={`${styles.statusChip} ${statusClass}`}>{STATUS_LABEL[project.status]}</span>
              <IconButton variant="ghost" onClick={() => setEditing(true)} aria-label="Editar projeto" title="Editar projeto">
                <Pencil size={14} strokeWidth={2} />
              </IconButton>
              {project.status === 'finalizado' && project.closedManually && (
                <IconButton
                  variant="ghost"
                  onClick={() => {
                    if (confirm(`Reabrir "${project.name}"? Ele volta a contar o que falta receber.`)) setClosedManually(false)
                  }}
                  aria-label="Reabrir projeto"
                  title="Reabrir projeto"
                >
                  <RotateCcw size={14} strokeWidth={2} />
                </IconButton>
              )}
              {isActive && (
                <>
                  {project.received > 0 && (
                    <IconButton
                      variant="ghost"
                      onClick={() => {
                        const diff = project.received - project.contractValue
                        const diffText =
                          Math.abs(diff) < 0.01
                            ? ''
                            : ` A diferença de ${diff < 0 ? '−' : '+'}R$ ${currency(Math.abs(diff))} fica registrada como diferença acordada, não como valor a receber.`
                        if (confirm(`Finalizar "${project.name}" com R$ ${currency(project.received)} recebido?${diffText}`)) setClosedManually(true)
                      }}
                      aria-label="Finalizar projeto"
                      title="Finalizar projeto"
                    >
                      <CheckCircle2 size={14} strokeWidth={2} />
                    </IconButton>
                  )}
                  {project.status === 'em_andamento' ? (
                    <IconButton variant="ghost" onClick={() => changeStatus('pausado')} aria-label="Pausar projeto" title="Pausar projeto">
                      <Pause size={14} strokeWidth={2} />
                    </IconButton>
                  ) : (
                    <IconButton variant="ghost" onClick={() => changeStatus('em_andamento')} aria-label="Retomar projeto" title="Retomar projeto">
                      <Play size={14} strokeWidth={2} />
                    </IconButton>
                  )}
                  {/* Cancelar = ícone "proibido" (13/10): a lixeira agora é só
                      pra excluir de vez, nunca duas ações com o mesmo ícone. */}
                  <IconButton
                    variant="ghost"
                    onClick={() => {
                      if (confirm(`Cancelar "${project.name}"? Isso não apaga recebimentos já lançados.`)) changeStatus('cancelado')
                    }}
                    aria-label="Cancelar projeto"
                    title="Cancelar projeto"
                  >
                    <Ban size={14} strokeWidth={2} />
                  </IconButton>
                </>
              )}
              {canDelete && (
                <IconButton variant="danger" onClick={deleteProject} aria-label="Excluir projeto" title="Excluir projeto">
                  <Trash2 size={14} strokeWidth={2} />
                </IconButton>
              )}
            </div>
          </div>
          <div className={styles.projectHeaderBottom}>
            <span className={styles.projectHeaderMeta}>
              {formatDate(project.startDate)} {project.endDate ? `— ${formatDate(project.endDate)}` : ''}
            </span>
            <div className={styles.projectHeaderValues}>
              {/* Fechado: o valor do projeto é o que caiu na conta, e o contrato
                  vira referência (06/10). Aberto: contrato + quanto falta. */}
              <span className={styles.projectValue}><Money>R$ {currency(project.status === 'finalizado' ? project.effectiveValue : project.contractValue)}</Money></span>
              {hasDifference ? (
                <span className={styles.projectSub}>
                  contrato <PlannedValue value={project.contractValue} /> · {differenceLabel} <Money>{differenceValue}</Money>
                </span>
              ) : project.status === 'finalizado' ? null : (
                <span className={styles.projectSub}>
                  recebido <Money>R$ {currency(project.received)}</Money> · falta <Money>R$ {currency(project.remaining)}</Money>
                </span>
              )}
              {project.currency && project.contractValueForeign != null && (
                <span className={styles.projectSub}>
                  progresso do contrato:{' '}
                  <Money>
                    {currencySymbol(project.currency)} {currency(project.receivedForeign ?? 0)} de {currencySymbol(project.currency)} {currency(project.contractValueForeign)}
                  </Money>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {expanded && (
        <div className={styles.projectDetail}>
          <div className={styles.detailStats}>
            <div className={styles.detailStat}>
              <span className={cards.heroLabel}>Dias totais</span>
              <span className={cards.statValue}>{project.daysTotal ?? '—'}</span>
            </div>
            <div className={styles.detailStat}>
              <span className={cards.heroLabel}>Imposto</span>
              <span className={cards.statValue}>
                <Money>R$ {currency(project.taxAmount)}</Money>
                {project.taxEstimated && <span className={styles.pendingNote}> (estimativa 6%)</span>}
              </span>
            </div>
            <div className={styles.detailStat}>
              <span className={cards.heroLabel}>Custo fornecedor</span>
              <span className={cards.statValue}><Money>R$ {currency(project.supplierCost)}</Money></span>
            </div>
            <div className={styles.detailStat}>
              <span className={cards.heroLabel}>Líquido</span>
              <span className={cards.statValue}><Money>R$ {currency(project.net)}</Money></span>
            </div>
            {hasDifference && (
              <div className={styles.detailStat}>
                <span className={cards.heroLabel}>{differenceLabel.charAt(0).toUpperCase() + differenceLabel.slice(1)}</span>
                <span className={cards.statValue}><Money>{differenceValue}</Money></span>
              </div>
            )}
            <div className={styles.detailStat}>
              <span className={cards.heroLabel}>Rendimento/dia</span>
              <span className={cards.statValue}>{project.yieldPerDay !== null ? <Money>{`R$ ${currency(project.yieldPerDay)}`}</Money> : '—'}</span>
            </div>
          </div>

          {loadingDetail && <p className={styles.helperText}>Carregando...</p>}

          {detail && (
            <>
              <div className={styles.detailSection}>
                <div className={styles.detailSubheadingRow}>
                  <h4 className={styles.detailSubheading}>
                    <Receipt size={13} strokeWidth={2} /> Recebimentos
                  </h4>
                  <ReceiptsAddButton detail={detail} onChanged={() => { loadDetail(); onChanged() }} />
                </div>
                <ReceiptsList detail={detail} onChanged={() => { loadDetail(); onChanged() }} />
              </div>

              <div className={styles.detailSection}>
                <div className={styles.detailSubheadingRow}>
                  <h4 className={styles.detailSubheading}>
                    <Users size={13} strokeWidth={2} /> Fornecedores
                  </h4>
                  <SupplierAddButton detail={detail} suppliers={suppliers} onChanged={() => { loadDetail(); onChanged() }} />
                </div>
                <SupplierCostsList detail={detail} onChanged={() => { loadDetail(); onChanged() }} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function ReceiptsList({ detail, onChanged }: { detail: ProjectDetail; onChanged: () => void }) {
  async function handleDelete(id: string) {
    await api.deleteProjectReceipt(id)
    onChanged()
  }

  if (detail.receipts.length === 0) {
    return <p className={styles.helperText}>Nenhum recebimento ainda.</p>
  }

  return (
    <div className={styles.subList}>
      {detail.receipts.map((r) => (
        <div key={r.id} className={styles.subRow}>
          <span>Parcela {r.installmentNumber}</span>
          <span>
            <Money>R$ {currency(r.amount)}</Money>
            {r.grossAmountForeign != null && (
              <span className={styles.subRowMeta}>
                {' '}
                (
                <Money>
                  {currencySymbol(r.currency ?? detail.currency)} {currency(r.grossAmountForeign)} bruto
                  {r.feeAmount != null && ` − ${currency(r.feeAmount)} tarifa`}
                  {r.iofAmount != null && ` − ${currency(r.iofAmount)} IOF`}
                  {r.settledForeign != null && ` · quita ${currencySymbol(detail.currency)} ${currency(r.settledForeign)}`}
                </Money>
                )
              </span>
            )}
          </span>
          <span className={styles.subRowMeta}>{formatDate(r.paymentDate)}</span>
          <IconButton variant="ghost" onClick={() => handleDelete(r.id)} aria-label="Remover">
            <Trash2 size={12} strokeWidth={2} />
          </IconButton>
        </div>
      ))}
    </div>
  )
}

function ReceiptsAddButton({ detail, onChanged }: { detail: ProjectDetail; onChanged: () => void }) {
  const [showAdd, setShowAdd] = useState(false)
  return (
    <>
      <button className={styles.addBtnSmall} onClick={() => setShowAdd(true)}>
        <Plus size={12} strokeWidth={2} /> Adicionar
      </button>
      {showAdd && (
        <AddReceiptModal
          detail={detail}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false)
            onChanged()
          }}
        />
      )}
    </>
  )
}

function AddReceiptModal({ detail, onClose, onSaved }: { detail: ProjectDetail; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState('')
  const [paymentDate, setPaymentDate] = useState('')
  const [grossAmountForeign, setGrossAmountForeign] = useState('')
  const [feeAmount, setFeeAmount] = useState('')
  const [iofAmount, setIofAmount] = useState('')
  // Moeda recebida (09/12, Luiz: "eu cobro em dólar e recebo em euro") —
  // começa na do contrato; trocando, pede quanto da fatura isso quita.
  const [receivedCurrency, setReceivedCurrency] = useState<string>(detail.currency ?? 'USD')
  const [settledForeign, setSettledForeign] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isForeign = Boolean(detail.currency)
  const otherCurrency = isForeign && receivedCurrency !== detail.currency

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!amount || !paymentDate) return
    if (otherCurrency && !(Number(settledForeign) > 0)) {
      setError(`Diga quanto da fatura (${currencySymbol(detail.currency)}) esse recebimento quita.`)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api.createProjectReceipt({
        projectId: detail.id,
        installmentNumber: detail.receipts.length + 1,
        amount: Number(amount),
        paymentDate,
        grossAmountForeign: isForeign && grossAmountForeign ? Number(grossAmountForeign) : null,
        feeAmount: isForeign && feeAmount ? Number(feeAmount) : null,
        iofAmount: isForeign && iofAmount ? Number(iofAmount) : null,
        currency: otherCurrency ? receivedCurrency : null,
        settledForeign: otherCurrency ? Number(settledForeign) : null,
      })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title="Novo recebimento"
      subtitle={`${detail.client.name} — ${detail.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={styles.cancelBtn} onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="new-receipt-form" className={cards.saveBtn} disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </>
      }
    >
      <form id="new-receipt-form" className={styles.form} onSubmit={handleSubmit}>
        {isForeign && (
          <>
            <p className={styles.helperText}>Digite os números exatos do extrato (Wise etc.) — nada aqui é calculado/estimado.</p>
            <div className={styles.formRow}>
              <Select label="Moeda recebida" value={receivedCurrency} onChange={(e) => setReceivedCurrency(e.target.value)}>
                <option value="USD">Dólar (US$)</option>
                <option value="EUR">Euro (€)</option>
              </Select>
              {otherCurrency && (
                <Input
                  label={`Quanto da fatura isso quita (${currencySymbol(detail.currency)})`}
                  type="number"
                  step="0.01"
                  value={settledForeign}
                  onChange={(e) => setSettledForeign(e.target.value)}
                />
              )}
            </div>
            <div className={styles.formRow}>
              <Input
                label={`Valor bruto recebido (${currencySymbol(receivedCurrency)})`}
                type="number"
                step="0.01"
                value={grossAmountForeign}
                onChange={(e) => setGrossAmountForeign(e.target.value)}
              />
              <Input label={`Tarifa (${currencySymbol(receivedCurrency)})`} type="number" step="0.01" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
              <Input label={`IOF (${currencySymbol(receivedCurrency)})`} type="number" step="0.01" value={iofAmount} onChange={(e) => setIofAmount(e.target.value)} />
            </div>
          </>
        )}
        <div className={styles.formRow}>
          <Input
            label={isForeign ? 'Valor líquido que caiu em R$' : 'Valor recebido (R$)'}
            type="number"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Input label="Data do pagamento" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </form>
    </ModalShell>
  )
}

function SupplierCostsList({ detail, onChanged }: { detail: ProjectDetail; onChanged: () => void }) {
  if (detail.supplierCosts.length === 0) {
    return <p className={styles.helperText}>Nenhum fornecedor nesse projeto.</p>
  }
  return (
    <div className={styles.subList}>
      {detail.supplierCosts.map((c) => (
        <SupplierCostRow key={c.id} cost={c} onChanged={onChanged} />
      ))}
    </div>
  )
}

function SupplierAddButton({
  detail,
  suppliers,
  onChanged,
}: {
  detail: ProjectDetail
  suppliers: Supplier[]
  onChanged: () => void
}) {
  const [showAddCost, setShowAddCost] = useState(false)
  return (
    <>
      <button className={styles.addBtnSmall} onClick={() => setShowAddCost(true)}>
        <Plus size={12} strokeWidth={2} /> Adicionar
      </button>
      {showAddCost && (
        <AddSupplierCostModal
          detail={detail}
          suppliers={suppliers}
          onClose={() => setShowAddCost(false)}
          onSaved={() => {
            setShowAddCost(false)
            onChanged()
          }}
        />
      )}
    </>
  )
}

function AddSupplierCostModal({
  detail,
  suppliers,
  onClose,
  onSaved,
}: {
  detail: ProjectDetail
  suppliers: Supplier[]
  onClose: () => void
  onSaved: () => void
}) {
  const [supplierChoice, setSupplierChoice] = useState(suppliers[0]?.id ?? NEW_SUPPLIER)
  const [newSupplierName, setNewSupplierName] = useState('')
  const [agreedAmount, setAgreedAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!agreedAmount) return
    setSaving(true)
    setError(null)
    try {
      let supplierId = supplierChoice
      if (supplierChoice === NEW_SUPPLIER) {
        if (!newSupplierName.trim()) {
          setError('Digite o nome do fornecedor novo.')
          setSaving(false)
          return
        }
        const supplier = await api.createSupplier(newSupplierName.trim())
        supplierId = supplier.id
      }
      await api.createProjectSupplierCost({ projectId: detail.id, supplierId, agreedAmount: Number(agreedAmount) })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title="Novo fornecedor no projeto"
      subtitle={`${detail.client.name} — ${detail.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={styles.cancelBtn} onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="new-supplier-cost-form" className={cards.saveBtn} disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </>
      }
    >
      <form id="new-supplier-cost-form" className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.formRow}>
          <Select label="Fornecedor" value={supplierChoice} onChange={(e) => setSupplierChoice(e.target.value)}>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={NEW_SUPPLIER}>+ Novo fornecedor</option>
          </Select>
          {supplierChoice === NEW_SUPPLIER && (
            <Input label="Nome do fornecedor" value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} />
          )}
          <Input label="Valor acordado (R$)" type="number" step="0.01" value={agreedAmount} onChange={(e) => setAgreedAmount(e.target.value)} />
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </form>
    </ModalShell>
  )
}

function SupplierCostRow({ cost, onChanged }: { cost: ProjectDetail['supplierCosts'][number]; onChanged: () => void }) {
  const [showAddPayment, setShowAddPayment] = useState(false)
  const paid = cost.payments.reduce((s, p) => s + p.amount, 0)

  return (
    <div className={styles.supplierBlock}>
      <div className={styles.subRow}>
        <span>{cost.supplier.name}</span>
        <span><Money>R$ {currency(cost.agreedAmount)}</Money></span>
        <span className={styles.subRowMeta}>
          pago <Money>R$ {currency(paid)}</Money> · falta <Money>R$ {currency(Math.max(0, cost.agreedAmount - paid))}</Money>
        </span>
        <button className={styles.smallBtn} onClick={() => setShowAddPayment(true)}>
          <Plus size={12} strokeWidth={2} /> Pagamento
        </button>
      </div>
      {cost.payments.length > 0 && (
        <div className={styles.subList}>
          {cost.payments.map((p) => (
            <div key={p.id} className={styles.subRow}>
              <span>Parcela {p.installmentNumber}</span>
              <span><Money>R$ {currency(p.amount)}</Money></span>
              <span className={styles.subRowMeta}>{formatDate(p.paymentDate)}</span>
            </div>
          ))}
        </div>
      )}

      {showAddPayment && (
        <AddSupplierPaymentModal
          cost={cost}
          onClose={() => setShowAddPayment(false)}
          onSaved={() => {
            setShowAddPayment(false)
            onChanged()
          }}
        />
      )}
    </div>
  )
}

function AddSupplierPaymentModal({
  cost,
  onClose,
  onSaved,
}: {
  cost: ProjectDetail['supplierCosts'][number]
  onClose: () => void
  onSaved: () => void
}) {
  const [amount, setAmount] = useState('')
  const [paymentDate, setPaymentDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!amount || !paymentDate) return
    if (otherCurrency && !(Number(settledForeign) > 0)) {
      setError(`Diga quanto da fatura (${currencySymbol(detail.currency)}) esse recebimento quita.`)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api.createSupplierPayment({
        projectSupplierCostId: cost.id,
        installmentNumber: cost.payments.length + 1,
        amount: Number(amount),
        paymentDate,
      })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title={`Pagamento — ${cost.supplier.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={styles.cancelBtn} onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="add-supplier-payment-form" className={cards.saveBtn} disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </>
      }
    >
      <form id="add-supplier-payment-form" className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.formRow}>
          <Input label="Valor pago (R$)" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input label="Data do pagamento" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </form>
    </ModalShell>
  )
}

// (Modal genérico local removido, 11/09 — as 4 modais deste arquivo agora
// usam o `ModalShell` compartilhado, ver components/ModalShell.tsx — tinha
// o mesmo bug de sheet inteira rolando junto com o cabeçalho.)

// ---------- Novo DAS ----------
// Virou modal (11/09, pedido do Luiz) — antes era um card inline que
// empurrava o resto da página pra baixo quando aberto, mesmo padrão de
// formulário-de-criação-vira-modal já usado em Registrar aporte/Lançar
// gasto manual.

function NewTaxPaymentModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const now = new Date()
  const [month, setMonth] = useState(String(now.getMonth() + 1))
  const [year, setYear] = useState(String(now.getFullYear()))
  const [preview, setPreview] = useState<{ totalRevenue: number; alreadyExists: boolean } | null>(null)
  const [amountPaid, setAmountPaid] = useState('')
  const [paymentDate, setPaymentDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function loadPreview() {
    api.taxPaymentPreview(Number(month), Number(year)).then(setPreview)
  }

  useEffect(loadPreview, [month, year])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!amountPaid || !paymentDate) return
    setSaving(true)
    setError(null)
    try {
      await api.createTaxPayment({
        competenceMonth: Number(month),
        competenceYear: Number(year),
        amountPaid: Number(amountPaid),
        paymentDate,
      })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title="Registrar DAS"
      subtitle="Um DAS por mês de competência — o valor é rateado entre os projetos que faturaram naquele mês."
      onClose={onClose}
      footer={
        <>
          <button type="button" className={styles.cancelBtn} onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="new-tax-payment-form" className={cards.saveBtn} disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </>
      }
    >
      <form id="new-tax-payment-form" className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.formRow}>
          <Input label="Mês de competência" type="number" min={1} max={12} value={month} onChange={(e) => setMonth(e.target.value)} />
          <Input label="Ano" type="number" value={year} onChange={(e) => setYear(e.target.value)} />
        </div>
        <div className={styles.previewNote}>
          {preview && (
            <>
              Faturou <Money>R$ {currency(preview.totalRevenue)}</Money> nesse mês.
              {preview.alreadyExists && ' Já existe um DAS pra essa competência — salvar vai substituir.'}
            </>
          )}
        </div>
        <div className={styles.formRow}>
          <Input label="Valor pago no boleto (R$)" type="number" step="0.01" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
          <Input label="Data do pagamento" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </form>
    </ModalShell>
  )
}
