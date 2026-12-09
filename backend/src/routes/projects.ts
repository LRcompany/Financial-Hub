import { Router } from "express";
import { parseCalendarInput } from "../services/dates.js";
import { prisma } from "../prisma.js";
import { isForeignCurrency } from "../services/fx.js";

export const projectsRouter = Router();

function monthRange(year: number, month: number) {
  return { gte: new Date(year, month - 1, 1), lt: new Date(year, month, 1) };
}

// ---------- categorias de ponte (Projetos → Orçamento) ----------
// Todo evento real de Projetos (recebimento, pagamento a fornecedor, DAS)
// também vira uma Transaction — é assim que "projetos traz as entradas pro
// Command" sem duplicar lançamento manual. As categorias são criadas sob
// demanda na primeira vez que precisam existir.

async function getOrCreateClientIncomeCategory(clientName: string) {
  const existing = await prisma.category.findFirst({ where: { name: clientName, type: "income" } });
  if (existing) return existing;
  let parent = await prisma.category.findFirst({ where: { name: "Projetos", type: "income", parentId: null } });
  if (!parent) {
    parent = await prisma.category.create({ data: { name: "Projetos", type: "income", kind: "non_essential" } });
  }
  return prisma.category.create({ data: { name: clientName, type: "income", kind: "non_essential", parentId: parent.id } });
}

async function getOrCreateSupplierExpenseCategory() {
  const existing = await prisma.category.findFirst({ where: { name: "Fornecedores", type: "expense" } });
  if (existing) return existing;
  const parent = await prisma.category.findFirst({ where: { name: "Empresa", type: "expense", parentId: null } });
  return prisma.category.create({
    data: { name: "Fornecedores", type: "expense", kind: "non_essential", parentId: parent?.id ?? null },
  });
}

// ---------- Clientes ----------

projectsRouter.get("/clients", async (_req, res) => {
  const clients = await prisma.client.findMany({ orderBy: { name: "asc" } });
  res.json(clients);
});

projectsRouter.post("/clients", async (req, res) => {
  const { name, isForeign } = req.body ?? {};
  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "Nome é obrigatório" });
  }
  const client = await prisma.client.create({ data: { name: name.trim(), isForeign: !!isForeign } });
  await getOrCreateClientIncomeCategory(client.name); // já deixa a categoria de receita pronta
  res.status(201).json(client);
});

projectsRouter.put("/clients/:id", async (req, res) => {
  const { name, isForeign } = req.body ?? {};
  const data: { name?: string; isForeign?: boolean } = {};
  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim()) return res.status(400).json({ error: "Nome não pode ser vazio" });
    data.name = name.trim();
  }
  if (isForeign !== undefined) data.isForeign = !!isForeign;
  const client = await prisma.client.update({ where: { id: req.params.id }, data });
  res.json(client);
});

// ---------- Fornecedores ----------

projectsRouter.get("/suppliers", async (_req, res) => {
  const suppliers = await prisma.supplier.findMany({ orderBy: { name: "asc" } });
  res.json(suppliers);
});

projectsRouter.post("/suppliers", async (req, res) => {
  const { name } = req.body ?? {};
  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "Nome é obrigatório" });
  }
  const supplier = await prisma.supplier.create({ data: { name: name.trim() } });
  res.status(201).json(supplier);
});

// ---------- Imposto (DAS) por projeto ----------
// Nacional: 6% fixo sobre o valor (quando tem NF), como sempre foi assumido.
// Estrangeiro: DAS é variável e só existe de verdade quando chega o boleto
// (TaxPayment) — o valor real daquele mês é rateado entre os projetos
// conforme a participação de cada um no faturamento do mês. Pra mês/parcela
// sem boleto real ainda (inclusive o que falta receber), usa 6% como base —
// mesma estimativa do nacional — e marca `estimated: true`; assim que o DAS
// real daquele mês entrar, o cálculo se atualiza sozinho pro valor real (Luiz
// confirmou: "usa a base que temos, depois atualizamos" — nunca "a definir"
// parado pra sempre).
function computeProjectTax(
  project: { contractValue: number; hasInvoice: boolean },
  client: { isForeign: boolean },
  receipts: { amount: number; paymentDate: Date }[],
  taxPayments: { competenceMonth: number; competenceYear: number; totalRevenue: number; amountPaid: number }[]
): { amount: number; estimated: boolean } {
  if (!project.hasInvoice) return { amount: 0, estimated: false };
  if (!client.isForeign) return { amount: project.contractValue * 0.06, estimated: false };

  const byMonth = new Map<string, number>();
  for (const r of receipts) {
    const key = `${r.paymentDate.getFullYear()}-${r.paymentDate.getMonth() + 1}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + r.amount);
  }

  let total = 0;
  let estimated = false;
  let receivedSoFar = 0;
  for (const [key, amountInMonth] of byMonth) {
    receivedSoFar += amountInMonth;
    const [y, m] = key.split("-").map(Number);
    const tp = taxPayments.find((t) => t.competenceYear === y && t.competenceMonth === m);
    if (tp && tp.totalRevenue > 0) {
      total += (amountInMonth / tp.totalRevenue) * tp.amountPaid;
    } else {
      total += amountInMonth * 0.06;
      estimated = true;
    }
  }
  const notYetReceived = Math.max(0, project.contractValue - receivedSoFar);
  if (notYetReceived > 0) {
    total += notYetReceived * 0.06;
    estimated = true;
  }
  return { amount: total, estimated };
}

// ---------- Fechamento do projeto (06/10) ----------
// Pedido do Luiz: "tem projetos que recebo em dólares... recebi o que foi
// acordado mas a variação pro real não está igual, e isso tudo bem".
// - Contrato em moeda estrangeira (`currency` + `contractValueForeign`) fecha
//   quando o BRUTO recebido NA MOEDA DO CONTRATO chega ao combinado — nunca
//   pelo BRL (estimativa do dia do cadastro; câmbio e tarifa nunca batem).
//   Também não fecha pelo BRL antes da hora (câmbio subiu, 80% pago).
// - Contrato em BRL fecha quando o recebido chega ao contrato.
// - `closedManuallyAt` fecha à mão (cliente pagou a menos ou a mais).
// Fechado → o valor do projeto em BRL vira o que REALMENTE caiu na conta
// (`effectiveValue`): receita bruta/líquida, DAS estimado e "a receber" usam
// esse, e a diferença pro contrato vira `difference` (variação cambial,
// diferença acordada ou recebido a mais) — informativa, nunca dívida.
// `asOf`: fechamento como estava no fim de um mês passado.
type ClosureProject = {
  contractValue: number;
  contractValueForeign: number | null;
  currency: string | null;
  status: string;
  closedManuallyAt: Date | null;
  receipts: { amount: number; paymentDate: Date; grossAmountForeign: number | null; settledForeign?: number | null }[];
};

/** Parcela inteira na moeda do contrato (contrato ÷ nº de parcelas), sem passar do que falta. */
export function fullInstallmentForeign(p: {
  contractValueForeign: number | null;
  installmentCount: number;
  receipts: { grossAmountForeign: number | null; settledForeign?: number | null }[];
}): number | null {
  if (p.contractValueForeign == null) return null;
  const already = p.receipts.reduce((s, r) => s + settledInContractCurrency(r), 0);
  const remaining = Math.max(0, p.contractValueForeign - already);
  const installment = p.contractValueForeign / Math.max(1, p.installmentCount);
  return Math.round(Math.min(installment, remaining) * 100) / 100;
}

/** Quanto o recebimento quita do contrato, na moeda do contrato (09/12: pode ter vindo em outra moeda). */
export function settledInContractCurrency(r: { grossAmountForeign: number | null; settledForeign?: number | null }): number {
  return r.settledForeign ?? r.grossAmountForeign ?? 0;
}
function projectClosure(p: ClosureProject, asOf: Date | null = null) {
  const receipts = (asOf ? p.receipts.filter((r) => r.paymentDate < asOf) : [...p.receipts]).sort(
    (a, b) => a.paymentDate.getTime() - b.paymentDate.getTime()
  );
  const received = receipts.reduce((s, r) => s + r.amount, 0);
  const isForeign = !!p.currency && p.contractValueForeign != null;
  const receivedForeign = isForeign ? receipts.reduce((s, r) => s + settledInContractCurrency(r), 0) : null;
  const target = isForeign ? p.contractValueForeign! : p.contractValue;
  const active = p.status !== "cancelado" && p.status !== "pausado";

  let autoClosedAt: Date | null = null;
  let cumulative = 0;
  for (const r of receipts) {
    cumulative += isForeign ? settledInContractCurrency(r) : r.amount;
    if (cumulative >= target - 0.005) {
      autoClosedAt = r.paymentDate;
      break;
    }
  }
  const manualClosedAt = p.closedManuallyAt && (!asOf || p.closedManuallyAt < asOf) ? p.closedManuallyAt : null;
  const closed = active && (autoClosedAt != null || manualClosedAt != null);
  const closedBy: "currency" | "received" | "manual" | null = !closed
    ? null
    : autoClosedAt
      ? isForeign
        ? "currency"
        : "received"
      : "manual";
  const effectiveValue = closed ? received : p.contractValue;
  return {
    received,
    receivedForeign,
    closed,
    closedBy,
    closedAt: closed ? (autoClosedAt ?? manualClosedAt) : null,
    effectiveValue,
    difference: closed ? received - p.contractValue : 0,
  };
}

// ---------- Projetos ----------

projectsRouter.get("/projects", async (_req, res) => {
  const [projects, taxPayments] = await Promise.all([
    prisma.project.findMany({
      include: { client: true, receipts: true, supplierCosts: { include: { payments: true, supplier: true } } },
      orderBy: { startDate: "desc" },
    }),
    prisma.taxPayment.findMany(),
  ]);

  const result = projects.map((p) => {
    // Fechamento e valor real do projeto — ver `projectClosure`.
    const closure = projectClosure(p);
    const received = closure.received;
    const remaining = Math.max(0, closure.effectiveValue - received);
    // Progresso na moeda do contrato (07/09) — bruto recebido contra o
    // combinado, os dois na MESMA moeda. Desde 06/10 é ele que decide se um
    // contrato estrangeiro fechou.
    const receivedForeign = closure.receivedForeign;
    const remainingForeign = p.currency && p.contractValueForeign != null ? Math.max(0, p.contractValueForeign - (receivedForeign ?? 0)) : null;
    const supplierCost = p.supplierCosts.reduce((s, c) => s + c.agreedAmount, 0);
    const supplierPaid = p.supplierCosts.reduce((s, c) => s + c.payments.reduce((ps, pay) => ps + pay.amount, 0), 0);
    const tax = computeProjectTax({ contractValue: closure.effectiveValue, hasInvoice: p.hasInvoice }, p.client, p.receipts, taxPayments);
    const net = closure.effectiveValue - tax.amount - supplierCost;
    const daysTotal = p.endDate ? Math.round((p.endDate.getTime() - p.startDate.getTime()) / 86400000) : null;
    const yieldPerDay = daysTotal ? net / daysTotal : null;
    const effectiveStatus = p.status === "cancelado" || p.status === "pausado" ? p.status : closure.closed ? "finalizado" : "em_andamento";

    return {
      id: p.id,
      client: { id: p.client.id, name: p.client.name, isForeign: p.client.isForeign },
      name: p.name,
      startDate: p.startDate,
      endDate: p.endDate,
      contractValue: p.contractValue,
      contractValueForeign: p.contractValueForeign,
      currency: p.currency,
      hasInvoice: p.hasInvoice,
      installmentCount: p.installmentCount,
      status: effectiveStatus,
      // Fechamento (06/10): como fechou, valor real em BRL e diferença pro
      // contrato (variação cambial / diferença acordada / recebido a mais).
      closedBy: closure.closedBy,
      closedAt: closure.closedAt,
      closedManually: p.closedManuallyAt != null,
      effectiveValue: closure.effectiveValue,
      difference: closure.difference,
      daysTotal,
      received,
      remaining,
      receivedForeign,
      remainingForeign,
      supplierCost,
      supplierPaid,
      taxAmount: tax.amount,
      taxEstimated: tax.estimated,
      net,
      yieldPerDay,
      // Anos em que caiu dinheiro do projeto (13/11) — a lista de Projetos
      // mostra no ano quem começou nele OU recebeu nele.
      receiptYears: [...new Set(p.receipts.map((r) => r.paymentDate.getUTCFullYear()))].sort(),
      suppliers: p.supplierCosts.map((c) => ({
        id: c.id,
        supplierId: c.supplierId,
        supplierName: c.supplier.name,
        agreedAmount: c.agreedAmount,
        installmentCount: c.installmentCount,
        paid: c.payments.reduce((s, pay) => s + pay.amount, 0),
      })),
    };
  });

  // Finalizado vai pro fim da lista (opaco na UI) — dentro de cada grupo,
  // mantém a ordem mais recente primeiro.
  result.sort((a, b) => {
    const rank = (s: string) => (s === "finalizado" ? 1 : 0);
    const byStatus = rank(a.status) - rank(b.status);
    if (byStatus !== 0) return byStatus;
    return b.startDate.getTime() - a.startDate.getTime();
  });

  res.json(result);
});

projectsRouter.get("/projects/:id", async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: {
      client: true,
      receipts: { orderBy: { installmentNumber: "asc" } },
      supplierCosts: { include: { supplier: true, payments: { orderBy: { installmentNumber: "asc" } } } },
    },
  });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });
  res.json(project);
});

projectsRouter.post("/projects", async (req, res) => {
  const { clientId, name, startDate, endDate, contractValue, hasInvoice, installmentCount, contractValueForeign, currency } = req.body ?? {};
  if (!clientId || !name || !startDate || typeof contractValue !== "number") {
    return res.status(400).json({ error: "Campos obrigatórios: clientId, name, startDate, contractValue" });
  }
  if (currency && !isForeignCurrency(currency)) return res.status(400).json({ error: "Moeda do contrato precisa ser USD ou EUR" });
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) return res.status(404).json({ error: "Cliente não encontrado" });

  const project = await prisma.project.create({
    data: {
      clientId,
      name,
      startDate: parseCalendarInput(startDate),
      endDate: endDate ? parseCalendarInput(endDate) : null,
      contractValue,
      hasInvoice: hasInvoice ?? true,
      installmentCount: installmentCount ?? 1,
      contractValueForeign: typeof contractValueForeign === "number" ? contractValueForeign : null,
      currency: currency || null,
    },
  });
  res.status(201).json(project);
});

projectsRouter.put("/projects/:id", async (req, res) => {
  const { clientId, name, startDate, endDate, contractValue, hasInvoice, installmentCount, status, contractValueForeign, currency, closedManually } = req.body ?? {};
  const data: Record<string, unknown> = {};
  // Editar projeto (01/12, Luiz: "me coloca a opção de editar, às vezes os
  // valores mudam") — inclusive trocar o cliente.
  if (clientId !== undefined) {
    if (!(await prisma.client.findUnique({ where: { id: clientId } }))) return res.status(404).json({ error: "Cliente não encontrado" });
    data.clientId = clientId;
  }
  // Finalizar/reabrir à mão (06/10) — ver `projectClosure`.
  if (closedManually !== undefined) data.closedManuallyAt = closedManually ? new Date() : null;
  if (name !== undefined) data.name = name;
  if (startDate !== undefined) data.startDate = parseCalendarInput(startDate);
  if (endDate !== undefined) data.endDate = endDate ? parseCalendarInput(endDate) : null;
  if (contractValue !== undefined) data.contractValue = contractValue;
  if (hasInvoice !== undefined) data.hasInvoice = hasInvoice;
  if (installmentCount !== undefined) data.installmentCount = installmentCount;
  if (contractValueForeign !== undefined) data.contractValueForeign = contractValueForeign;
  if (currency !== undefined) {
    if (currency && !isForeignCurrency(currency)) return res.status(400).json({ error: "Moeda do contrato precisa ser USD ou EUR" });
    data.currency = currency || null;
  }
  if (status !== undefined) {
    if (!["em_andamento", "pausado", "cancelado"].includes(status)) {
      return res.status(400).json({ error: "status precisa ser em_andamento, pausado ou cancelado (finalizado é automático)" });
    }
    data.status = status;
  }
  const project = await prisma.project.update({ where: { id: req.params.id }, data });
  res.json(project);
});

// DELETE /projects/:id (13/10, pedido do Luiz: "por que não consigo excluir
// o projeto MAAC - MKT COLLATERALS?") — só projeto SEM recebimento e SEM
// pagamento a fornecedor. Recebimento vira Transaction de entrada (Orçamento,
// DAS) e pagamento a fornecedor vira saída: apagar o projeto apagaria esse
// histórico junto, então esses só podem ser cancelados. Custo de fornecedor
// combinado mas nunca pago sai junto com o projeto.
projectsRouter.delete("/projects/:id", async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: { receipts: { select: { id: true } }, supplierCosts: { include: { payments: { select: { id: true } } } } },
  });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });
  const hasSupplierPayment = project.supplierCosts.some((c) => c.payments.length > 0);
  if (project.receipts.length > 0 || hasSupplierPayment) {
    return res.status(409).json({ error: "Projeto com recebimento ou pagamento a fornecedor não pode ser excluído — só cancelado." });
  }
  await prisma.$transaction([
    prisma.projectSupplierCost.deleteMany({ where: { projectId: project.id } }),
    prisma.project.delete({ where: { id: project.id } }),
  ]);
  res.json({ deleted: true });
});

// ---------- Recebimentos ----------

projectsRouter.post("/project-receipts", async (req, res) => {
  const { projectId, installmentNumber, amount, paymentDate, grossAmountForeign, feeAmount, iofAmount, currency, settledForeign } = req.body ?? {};
  if (!projectId || typeof amount !== "number" || !paymentDate) {
    return res.status(400).json({ error: "Campos obrigatórios: projectId, amount, paymentDate" });
  }
  const project = await prisma.project.findUnique({ where: { id: projectId }, include: { client: true, receipts: true } });
  if (!project) return res.status(404).json({ error: "Projeto não encontrado" });
  // Moeda recebida ≠ moeda do contrato (09/12): o recebimento quita a parcela
  // inteira (Luiz: "eu sempre vou receber o valor total convertido").
  const receiptCurrency = currency && currency !== project.currency ? currency : null;
  let settles: number | null = null;
  if (receiptCurrency) {
    if (!project.currency) return res.status(400).json({ error: "Projeto em R$ não tem moeda de recebimento" });
    if (!isForeignCurrency(receiptCurrency)) return res.status(400).json({ error: "Moeda recebida precisa ser USD ou EUR" });
    settles = typeof settledForeign === "number" && settledForeign > 0 ? settledForeign : fullInstallmentForeign(project);
    if (settles == null) return res.status(400).json({ error: "Projeto sem valor do contrato na moeda estrangeira" });
  }

  const category = await getOrCreateClientIncomeCategory(project.client.name);

  const receipt = await prisma.projectReceipt.create({
    data: {
      projectId,
      installmentNumber: installmentNumber ?? 1,
      amount,
      paymentDate: parseCalendarInput(paymentDate),
      grossAmountForeign: typeof grossAmountForeign === "number" ? grossAmountForeign : null,
      feeAmount: typeof feeAmount === "number" ? feeAmount : null,
      iofAmount: typeof iofAmount === "number" ? iofAmount : null,
      currency: receiptCurrency,
      settledForeign: settles,
    },
  });
  await prisma.transaction.create({
    data: {
      date: parseCalendarInput(paymentDate),
      type: "income",
      description: `${project.client.name} — ${project.name} (parcela ${receipt.installmentNumber})`,
      amount,
      source: "manual",
      categoryId: category.id,
      projectReceiptId: receipt.id,
    },
  });
  res.status(201).json(receipt);
});

/** Deixa o recebimento com exatamente UMA entrada no Orçamento, do mesmo valor
 * e data — o conserto do aviso "Recebimento de projeto sem entrada" (27/10). */
export async function ensureReceiptTransaction(receiptId: string) {
  const receipt = await prisma.projectReceipt.findUnique({ where: { id: receiptId }, include: { project: { include: { client: true } }, transactions: true } });
  if (!receipt) return;
  const [keep, ...extra] = receipt.transactions;
  if (extra.length) await prisma.transaction.deleteMany({ where: { id: { in: extra.map((t) => t.id) } } });
  if (keep) {
    await prisma.transaction.update({ where: { id: keep.id }, data: { amount: receipt.amount, date: receipt.paymentDate, type: "income" } });
    return;
  }
  const category = await getOrCreateClientIncomeCategory(receipt.project.client.name);
  await prisma.transaction.create({
    data: {
      date: receipt.paymentDate,
      type: "income",
      description: `${receipt.project.client.name} — ${receipt.project.name} (parcela ${receipt.installmentNumber})`,
      amount: receipt.amount,
      source: "manual",
      categoryId: category.id,
      projectReceiptId: receipt.id,
    },
  });
}

projectsRouter.delete("/project-receipts/:id", async (req, res) => {
  await prisma.transaction.deleteMany({ where: { projectReceiptId: req.params.id } });
  await prisma.projectReceipt.delete({ where: { id: req.params.id } });
  res.json({ deleted: true });
});

// ---------- Custo de fornecedor por projeto ----------

projectsRouter.post("/project-supplier-costs", async (req, res) => {
  const { projectId, supplierId, agreedAmount, installmentCount } = req.body ?? {};
  if (!projectId || !supplierId || typeof agreedAmount !== "number") {
    return res.status(400).json({ error: "Campos obrigatórios: projectId, supplierId, agreedAmount" });
  }
  const cost = await prisma.projectSupplierCost.create({
    data: { projectId, supplierId, agreedAmount, installmentCount: installmentCount ?? 1 },
  });
  res.status(201).json(cost);
});

// ---------- Pagamentos a fornecedor ----------

projectsRouter.post("/supplier-payments", async (req, res) => {
  const { projectSupplierCostId, installmentNumber, amount, paymentDate } = req.body ?? {};
  if (!projectSupplierCostId || typeof amount !== "number" || !paymentDate) {
    return res.status(400).json({ error: "Campos obrigatórios: projectSupplierCostId, amount, paymentDate" });
  }
  const cost = await prisma.projectSupplierCost.findUnique({
    where: { id: projectSupplierCostId },
    include: { supplier: true },
  });
  if (!cost) return res.status(404).json({ error: "Custo de fornecedor não encontrado" });

  const category = await getOrCreateSupplierExpenseCategory();
  const payment = await prisma.supplierPayment.create({
    data: { projectSupplierCostId, installmentNumber: installmentNumber ?? 1, amount, paymentDate: parseCalendarInput(paymentDate) },
  });
  await prisma.transaction.create({
    data: {
      date: parseCalendarInput(paymentDate),
      type: "expense",
      description: `${cost.supplier.name} (parcela ${payment.installmentNumber})`,
      amount,
      source: "manual",
      categoryId: category.id,
      supplierPaymentId: payment.id,
    },
  });
  res.status(201).json(payment);
});

// ---------- DAS (imposto real) ----------

// GET /api/tax-payments/preview?month&year — quanto faturou nesse mês de
// competência (soma de ProjectReceipt), pra ele saber que número usar no
// boleto antes de confirmar o pagamento.
projectsRouter.get("/tax-payments/preview", async (req, res) => {
  const month = Number(req.query.month);
  const year = Number(req.query.year);
  if (!month || !year) return res.status(400).json({ error: "Query params obrigatórios: month, year" });
  const agg = await prisma.projectReceipt.aggregate({ where: { paymentDate: monthRange(year, month) }, _sum: { amount: true } });
  const existing = await prisma.taxPayment.findUnique({ where: { competenceMonth_competenceYear: { competenceMonth: month, competenceYear: year } } });
  res.json({ totalRevenue: agg._sum.amount ?? 0, alreadyExists: !!existing });
});

projectsRouter.get("/tax-payments", async (_req, res) => {
  const payments = await prisma.taxPayment.findMany({ orderBy: [{ competenceYear: "desc" }, { competenceMonth: "desc" }] });
  res.json(payments);
});

projectsRouter.post("/tax-payments", async (req, res) => {
  const { competenceMonth, competenceYear, totalRevenue, amountPaid, paymentDate } = req.body ?? {};
  if (!competenceMonth || !competenceYear || typeof amountPaid !== "number" || !paymentDate) {
    return res.status(400).json({ error: "Campos obrigatórios: competenceMonth, competenceYear, amountPaid, paymentDate" });
  }
  let revenue = totalRevenue;
  if (typeof revenue !== "number") {
    const agg = await prisma.projectReceipt.aggregate({
      where: { paymentDate: monthRange(competenceYear, competenceMonth) },
      _sum: { amount: true },
    });
    revenue = agg._sum.amount ?? 0;
  }

  const tax = await prisma.taxPayment.upsert({
    where: { competenceMonth_competenceYear: { competenceMonth, competenceYear } },
    update: { totalRevenue: revenue, amountPaid, paymentDate: parseCalendarInput(paymentDate) },
    create: { competenceMonth, competenceYear, totalRevenue: revenue, amountPaid, paymentDate: parseCalendarInput(paymentDate) },
  });

  // Registrar o DAS NÃO cria mais gasto no Orçamento (23/10). O Luiz paga o
  // DAS sempre com um Pix da 99 pro CNPJ que leva DAS + INSS + contador, e
  // esse Pix já entra como gasto (dividido em Imposto + Contador) — o
  // lançamento automático contava o DAS duas vezes (out/26: R$363,77 a mais).
  // O TaxPayment continua alimentando Projetos (imposto pago, DAS real do
  // mês). Transaction antiga já ligada a um DAS (meses anteriores) segue
  // sendo atualizada numa correção, pra não ficar com valor desatualizado.
  const existingTx = await prisma.transaction.findFirst({ where: { taxPaymentId: tax.id } });
  if (existingTx) {
    await prisma.transaction.update({
      where: { id: existingTx.id },
      data: {
        date: parseCalendarInput(paymentDate),
        amount: amountPaid,
        description: `DAS — referente a ${String(competenceMonth).padStart(2, "0")}/${competenceYear}`,
      },
    });
  }

  res.status(201).json(tax);
});

// GET /api/projects-summary?year=2026
// Status financeiro dos projetos — tudo somado a partir de ProjectReceipt,
// TaxPayment, SupplierPayment e Project, sem número fixo.
projectsRouter.get("/projects-summary", async (req, res) => {
  const now = new Date();
  const year = req.query.year ? Number(req.query.year) : now.getFullYear();
  const month = req.query.month ? Number(req.query.month) : now.getMonth() + 1;
  const lastMonthDate = new Date(year, month - 2, 1);

  const [receivedThisMonthAgg, receivedLastMonthAgg, receivedThisYearAgg, taxAgg, allReceipts, projects, allSupplierPayments, taxPayments] =
    await Promise.all([
      prisma.projectReceipt.aggregate({ where: { paymentDate: monthRange(year, month) }, _sum: { amount: true } }),
      prisma.projectReceipt.aggregate({
        where: { paymentDate: monthRange(lastMonthDate.getFullYear(), lastMonthDate.getMonth() + 1) },
        _sum: { amount: true },
      }),
      prisma.projectReceipt.aggregate({
        where: { paymentDate: { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) } },
        _sum: { amount: true },
      }),
      prisma.taxPayment.aggregate({ where: { competenceYear: year }, _sum: { amountPaid: true } }),
      prisma.projectReceipt.findMany({ include: { project: { include: { client: true } } } }),
      prisma.project.findMany({ include: { client: true, receipts: true, supplierCosts: { include: { payments: true } } } }),
      prisma.supplierPayment.findMany(),
      prisma.taxPayment.findMany(),
    ]);

  // "Receita Bruta"/"Receita Líquida" — espelha a aba Visão Geral da
  // planilha: bruta é a soma do VALOR de todo projeto não cancelado (não é
  // "recebido", é o valor contratado inteiro), líquida desconta imposto
  // (quando conhecido — projeto de cliente estrangeiro sem DAS do mês ainda
  // não entra na conta, pra não inventar) e custo de fornecedor.
  const notCancelled = projects.filter((p) => p.status !== "cancelado");
  // Valor real do projeto: contrato enquanto aberto, recebido quando fechado
  // (06/10 — ver `projectClosure`).
  const closureOf = new Map(projects.map((p) => [p.id, projectClosure(p)]));
  const valueOf = (p: { id: string }) => closureOf.get(p.id)!.effectiveValue;
  const grossRevenue = notCancelled.reduce((sum, p) => sum + valueOf(p), 0);
  let netRevenue = 0;
  let taxEstimatedTotal = 0;
  let hasEstimatedTax = false;
  for (const p of notCancelled) {
    const supplierCost = p.supplierCosts.reduce((s, c) => s + c.agreedAmount, 0);
    const tax = computeProjectTax({ contractValue: valueOf(p), hasInvoice: p.hasInvoice }, p.client, p.receipts, taxPayments);
    if (tax.estimated) hasEstimatedTax = true;
    taxEstimatedTotal += tax.amount;
    netRevenue += valueOf(p) - tax.amount - supplierCost;
  }
  // imposto pago de verdade (o que já virou Transaction real na categoria
  // "Imposto" do Orçamento) — todo-tempo, não só o ano corrente, pra bater
  // com "quanto eu paguei no final" independente de quando o boleto chegou.
  const taxPaidTotal = taxPayments.reduce((sum, t) => sum + t.amountPaid, 0);

  // "Ganhos totais por cliente" — mesma base da Receita Bruta (valor
  // contratado, não recebido), é o que a pizza da Visão Geral mostra.
  const clientContractMap = new Map<string, number>();
  for (const p of notCancelled) {
    clientContractMap.set(p.client.name, (clientContractMap.get(p.client.name) ?? 0) + valueOf(p));
  }
  // Maior primeiro (16/10, pedido do Luiz: "ordene por valor do maior pro
  // menor") — vale pra pizza+legenda em Projetos, Início e relatório.
  const clientContractValue = [...clientContractMap.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);

  // Média mensal e série pro gráfico — SÓ o ano corrente, de janeiro até o
  // mês atual (pedido do Luiz, 08/09: antes era rolling 12 meses, que
  // misturava até 3 meses do ANO PASSADO na média; "Recebido no ano" já
  // travava certo no ano corrente, isso aqui tinha ficado de fora).
  const monthlyReceived: { label: string; value: number }[] = [];
  for (let m = 1; m <= month; m++) {
    const d = new Date(year, m - 1, 1);
    const total = allReceipts
      .filter((r) => r.paymentDate >= d && r.paymentDate < new Date(year, m, 1))
      .reduce((sum, r) => sum + r.amount, 0);
    monthlyReceived.push({ label: d.toLocaleDateString("pt-BR", { month: "short" }), value: total });
  }
  const monthsWithData = monthlyReceived.filter((m) => m.value > 0).length || 1;
  const avgMonthlyThisYear = monthlyReceived.reduce((sum, m) => sum + m.value, 0) / monthsWithData;

  // Média de renda (20/11, Luiz): soma dos últimos 12 meses ÷ 12, SEMPRE —
  // em qualquer mês do ano (a de cima, "desde janeiro", encolhia a base em
  // janeiro/fevereiro). Mês antes do primeiro recebimento registrado no
  // sistema é "sem dado" — continua dividindo por 12, mas a tela avisa.
  const firstReceipt = allReceipts.reduce<Date | null>((min, r) => (!min || r.paymentDate < min ? r.paymentDate : min), null);
  const firstDataMonth = firstReceipt ? new Date(firstReceipt.getFullYear(), firstReceipt.getMonth(), 1) : null;
  let last12Total = 0;
  const last12MissingMonths: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const start = new Date(year, month - 1 - i, 1);
    const end = new Date(year, month - i, 1);
    last12Total += allReceipts.filter((r) => r.paymentDate >= start && r.paymentDate < end).reduce((sum, r) => sum + r.amount, 0);
    if (!firstDataMonth || start < firstDataMonth) last12MissingMonths.push(start.toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(" de ", "/").replace(".", ""));
  }
  const avgMonthlyLast12 = last12Total / 12;

  // saldo a receber = valor de contrato - já recebido, projetos não cancelados.
  // `asOf` (02/10, Projetos com seletor de mês): saldo como estava no FIM de
  // um mês passado — só projeto que já tinha começado e só recebimento até
  // ali. Sem `asOf` = hoje, contando tudo (inclusive projeto já fechado que
  // começa mês que vem — é dinheiro a receber de verdade).
  const openProjects = projects.filter((p) => p.status !== "cancelado");
  function outstandingAsOf(asOf: Date | null): number {
    return openProjects.reduce((sum, p) => {
      if (asOf && p.startDate >= asOf) return sum;
      const c = projectClosure(p, asOf);
      return sum + Math.max(0, c.effectiveValue - c.received);
    }, 0);
  }
  const monthEndReq = new Date(year, month, 1);
  const isPastMonth = monthEndReq <= now;
  const outstanding = outstandingAsOf(isPastMonth ? monthEndReq : null);
  const receivedThisMonth = receivedThisMonthAgg._sum.amount ?? 0;
  const outstandingLastMonth = outstandingAsOf(new Date(year, month - 1, 1));

  // fornecedor: pago vs a pagar (agreedAmount - pago), projetos não cancelados
  const supplierPaid = allSupplierPayments.reduce((s, p) => s + p.amount, 0);
  const supplierOutstanding = openProjects.reduce((sum, p) => {
    const agreed = p.supplierCosts.reduce((s, c) => s + c.agreedAmount, 0);
    const paid = p.supplierCosts.reduce((s, c) => s + c.payments.reduce((ps, pay) => ps + pay.amount, 0), 0);
    return sum + Math.max(0, agreed - paid);
  }, 0);

  // dias trabalhados / finalizados / em aberto — mesma regra do GET /projects
  let totalDays = 0;
  let finalizedCount = 0;
  let openCount = 0;
  for (const p of projects) {
    if (p.endDate) totalDays += Math.round((p.endDate.getTime() - p.startDate.getTime()) / 86400000);
    if (p.status === "cancelado") continue;
    if (closureOf.get(p.id)!.closed) finalizedCount++;
    else openCount++;
  }

  // receita por cliente no ano
  const clientRevenueMap = new Map<string, number>();
  for (const r of allReceipts) {
    if (r.paymentDate.getFullYear() !== year) continue;
    const name = r.project.client.name;
    clientRevenueMap.set(name, (clientRevenueMap.get(name) ?? 0) + r.amount);
  }
  const clientRevenue = [...clientRevenueMap.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);

  // "ativo" de verdade: status manual em_andamento/pausado E ainda não
  // recebeu tudo — mesma regra derivada usada em finalizedCount/openCount
  // acima (senão um projeto 100% recebido continuava aparecendo "ativo" só
  // porque ninguém tinha ido lá marcar "finalizado" manualmente).
  const activeProjects = projects
    .filter((p) => {
      if (p.status === "cancelado") return false;
      return !closureOf.get(p.id)!.closed;
    })
    .map((p) => ({
      id: p.id,
      name: p.name,
      client: p.client.name,
      status: p.status,
      contractValue: p.contractValue,
      received: p.receipts.reduce((s, r) => s + r.amount, 0),
    }));

  const receivedByProjectThisMonth = new Map<string, number>();
  const monthRangeReq = monthRange(year, month);
  for (const r of allReceipts) {
    if (r.paymentDate < monthRangeReq.gte || r.paymentDate >= monthRangeReq.lt) continue;
    const name = r.project.name;
    receivedByProjectThisMonth.set(name, (receivedByProjectThisMonth.get(name) ?? 0) + r.amount);
  }
  const bestProjectThisMonth =
    [...receivedByProjectThisMonth.entries()]
      .map(([name, received]) => ({ name, received }))
      .sort((a, b) => b.received - a.received)[0] ?? null;

  // "Projetos entregues esse mês" (pedido do Luiz, 15/09, relatório mensal:
  // "cadê os projetos entregues?") — não existe um campo manual de entrega
  // (confirmado com o Luiz: "a entrega está relacionada ao pagamento total
  // do projeto"), então é derivado: acha a data do recebimento que fez o
  // total acumulado bater o valor do contrato pela primeira vez (mesma regra
  // de `finalized`/`finalizedCount` acima — recebeu tudo = entregue) e
  // verifica se essa data caiu dentro do mês pedido. Projeto que já tinha
  // batido 100% em mês anterior não entra de novo (a entrega já aconteceu
  // lá, não agora).
  const deliveredThisMonth = notCancelled
    .map((p) => {
      // Data de fechamento (06/10): recebimento que completou o contrato na
      // moeda dele, ou a data em que foi finalizado à mão.
      const c = closureOf.get(p.id)!;
      const deliveryDate = c.closedAt;
      return deliveryDate ? { id: p.id, name: p.name, client: p.client.name, contractValue: c.effectiveValue, deliveryDate } : null;
    })
    .filter(
      (x): x is { id: string; name: string; client: string; contractValue: number; deliveryDate: Date } =>
        x != null && x.deliveryDate >= monthRangeReq.gte && x.deliveryDate < monthRangeReq.lt
    )
    .sort((a, b) => a.deliveryDate.getTime() - b.deliveryDate.getTime())
    .map((x) => ({ id: x.id, name: x.name, client: x.client, contractValue: x.contractValue, deliveryDate: x.deliveryDate.toISOString() }));

  // ---- relatório mensal (21/09): projetos que ENTRARAM no mês, imposto pago
  // no mês e dias trabalhados no mês (pra "quanto ganhei por dia") ----
  const startedThisMonth = notCancelled
    .filter((p) => p.startDate >= monthRangeReq.gte && p.startDate < monthRangeReq.lt)
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())
    .map((p) => ({ id: p.id, name: p.name, client: p.client.name, contractValue: p.contractValue, startDate: p.startDate.toISOString() }));
  // Imposto pago = TaxPayment cujo pagamento caiu no mês (data que o dinheiro
  // saiu, não a competência — competência é o mês de faturamento que o DAS
  // cobre, geralmente o anterior).
  const taxPaymentsThisMonth = taxPayments.filter((t) => t.paymentDate >= monthRangeReq.gte && t.paymentDate < monthRangeReq.lt);
  const taxPaidThisMonth = taxPaymentsThisMonth.reduce((sum, t) => sum + t.amountPaid, 0);
  // Dias trabalhados no mês: dias ÚTEIS (seg–sex) DISTINTOS cobertos por algum
  // projeto (início→fim) — dois projetos no mesmo dia contam 1 dia, não 2.
  // Fim de semana fora desde 01/10 (Luiz estranhou o "ganho por dia" do
  // relatório de setembro: contava sábado e domingo como dia trabalhado). Só
  // projeto COM data de fim entra, mesma regra de `totalDaysWorked` acima;
  // cancelado fica de fora.
  const DAY_MS = 86400000;
  const isWeekday = (t: number) => {
    const wd = new Date(t).getDay();
    return wd !== 0 && wd !== 6;
  };
  const workedDays = new Set<number>();
  for (const p of notCancelled) {
    if (!p.endDate) continue;
    const from = Math.max(p.startDate.getTime(), monthRangeReq.gte.getTime());
    const to = Math.min(p.endDate.getTime(), monthRangeReq.lt.getTime() - 1);
    for (let t = from; t <= to; t += DAY_MS) {
      if (isWeekday(t)) workedDays.add(Math.floor((t - monthRangeReq.gte.getTime()) / DAY_MS));
    }
  }
  const workedDaysThisMonth = workedDays.size;
  // Valor da diária (01/10, troca do "ganho por dia trabalhado" — que dividia
  // o RECEBIDO no mês pelos dias do mês, misturando caixa com período: o que
  // cai em setembro pode ser de projeto de agosto). Agora é o que o Luiz
  // COBRA por dia: soma do contrato ÷ soma dos dias úteis do projeto INTEIRO
  // (início→fim), nos projetos em andamento em algum dia do mês. Média
  // ponderada (projeto longo pesa mais), não média simples das diárias.
  let rateContract = 0;
  let rateDays = 0;
  for (const p of notCancelled) {
    if (!p.endDate) continue;
    if (p.endDate < monthRangeReq.gte || p.startDate >= monthRangeReq.lt) continue;
    let days = 0;
    for (let t = p.startDate.getTime(); t <= p.endDate.getTime(); t += DAY_MS) if (isWeekday(t)) days++;
    if (days === 0) continue;
    rateContract += valueOf(p);
    rateDays += days;
  }
  const dailyRateThisMonth = rateDays > 0 ? rateContract / rateDays : null;

  res.json({
    grossRevenue,
    netRevenue,
    taxEstimatedTotal,
    taxPaidTotal,
    hasEstimatedTax,
    receivedThisMonth,
    receivedLastMonth: receivedLastMonthAgg._sum.amount ?? 0,
    receivedThisYear: receivedThisYearAgg._sum.amount ?? 0,
    avgMonthlyThisYear,
    avgMonthlyLast12,
    last12MissingMonths,
    taxPaidThisYear: taxAgg._sum.amountPaid ?? 0,
    outstanding,
    outstandingLastMonth,
    supplierPaid,
    supplierOutstanding,
    totalDaysWorked: totalDays,
    finalizedCount,
    openCount,
    monthlyReceived,
    clientRevenue,
    clientContractValue,
    activeProjects,
    bestProjectThisMonth,
    deliveredThisMonth,
    startedThisMonth,
    taxPaidThisMonth,
    workedDaysThisMonth,
    dailyRateThisMonth,
  });
});
