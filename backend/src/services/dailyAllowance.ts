// Meta diária de gasto (20/11) — ver docs/blueprint.md.
//
// Luiz: "Cada categoria ganha uma marcação 'conta para a meta diária'.
// Aluguel, contas e usina ficam de fora." e "livre hoje = (meta diária × dias
// do mês − gasto variável até ontem − parcelas variáveis que ainda vão cair no
// mês) ÷ dias que faltam, contando hoje". A parcela entra pela categoria da
// compra e fica diluída pelos dias do mês — não pesa só no dia em que cai.

import { brDayString } from "./dates.js";

/**
 * Meta diária de um mês (17/12). Luiz: "a meta nova vale para o mês inteiro
 * que foi alterada" — mudou dia 16, os dias 1–15 também passam a ser julgados
 * por ela; meses anteriores ficam com a meta deles. Vale a linha mais recente
 * lançada até o fim do mês (mês pelo calendário brasileiro).
 */
export function goalForMonth(goals: { amount: number; effectiveFrom: Date }[], year: number, month: number): number | null {
  const key = `${year}-${String(month).padStart(2, "0")}`;
  let applicable: { amount: number; effectiveFrom: Date } | null = null;
  for (const g of goals) {
    if (brDayString(g.effectiveFrom).slice(0, 7) > key) continue;
    if (!applicable || g.effectiveFrom > applicable.effectiveFrom) applicable = g;
  }
  return applicable?.amount ?? null;
}

export type DailyItem = {
  day: number; // dia do mês (1–31), calendário brasileiro
  amount: number;
  isInstallment: boolean; // parcela de compra parcelada (lançada ou prevista)
  counts: boolean; // categoria conta pra meta diária
};

/** Categoria conta pra meta diária se ela E todas as mães contam. Sem categoria conta. */
export function countsForDailyGoal(
  categoryId: string | null,
  byId: Map<string, { countsForDailyGoal: boolean; parentId: string | null }>
): boolean {
  let id = categoryId;
  for (let guard = 0; id && guard < 5; guard++) {
    const c = byId.get(id);
    if (!c) return true;
    if (!c.countsForDailyGoal) return false;
    id = c.parentId;
  }
  return true;
}

/** Parcelas variáveis do mês inteiro, diluídas por dia. */
export function installmentShare(items: DailyItem[], daysInMonth: number): number {
  const total = items.filter((i) => i.counts && i.isInstallment).reduce((s, i) => s + i.amount, 0);
  return daysInMonth > 0 ? total / daysInMonth : 0;
}

/** O que pesa na meta num dia: gasto variável do dia (sem parcela) + a fatia diluída das parcelas. */
export function goalSpendOfDay(items: DailyItem[], day: number, share: number): number {
  return items.filter((i) => i.counts && !i.isInstallment && i.day === day).reduce((s, i) => s + i.amount, 0) + share;
}

/** Gasto variável (sem parcela) que conta pra meta, nos dias que `pick` aceita. */
export function variableSpent(items: DailyItem[], pick: (day: number) => boolean): number {
  return items.filter((i) => i.counts && !i.isInstallment && pick(i.day)).reduce((s, i) => s + i.amount, 0);
}

/**
 * Livre pra gastar hoje = o que cabe por dia no resto do mês (calculado com o
 * gasto até ontem) MENOS o que já saiu hoje. Negativo = já passou (a tela
 * mostra "passou R$ X").
 *
 * 08/12, Luiz: o gráfico mostrava R$ 1.404 gastos hoje e o texto dizia
 * "passou R$ 121" — antes o gasto do próprio dia não era descontado, o número
 * ficava parado o dia inteiro. "claro né... isso não é óbvio?"
 */
export function freeToSpendToday(goal: number, daysInMonth: number, today: number, items: DailyItem[]): number {
  const spentUntilYesterday = variableSpent(items, (d) => d < today);
  const spentToday = variableSpent(items, (d) => d === today);
  const installments = items.filter((i) => i.counts && i.isInstallment).reduce((s, i) => s + i.amount, 0);
  const daysLeft = daysInMonth - today + 1;
  return (goal * daysInMonth - spentUntilYesterday - installments) / daysLeft - spentToday;
}
