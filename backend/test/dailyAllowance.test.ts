// Meta diária (20/11) — ver services/dailyAllowance.ts.
import { describe, it, expect } from "vitest";
import { freeToSpendToday, goalSpendOfDay, installmentShare, countsForDailyGoal, goalForMonth, type DailyItem } from "../src/services/dailyAllowance.js";

describe("livre pra gastar hoje", () => {
  it("parcela de R$80 num mês de 30 dias baixa a meta de R$150 pra R$147,33", () => {
    const items: DailyItem[] = [{ day: 10, amount: 80, isInstallment: true, counts: true }];
    expect(freeToSpendToday(150, 30, 1, items)).toBeCloseTo(147.33, 2);
  });
  it("o dia em que a parcela cai não fica vermelho: pesa só a fatia diluída", () => {
    const items: DailyItem[] = [{ day: 10, amount: 80, isInstallment: true, counts: true }];
    const share = installmentShare(items, 30);
    expect(goalSpendOfDay(items, 10, share)).toBeCloseTo(2.67, 2);
    expect(goalSpendOfDay(items, 10, share)).toBeLessThan(150);
  });
  it("aluguel/contas (fora da meta) não mexem; gasto até ontem divide pelos dias que faltam, contando hoje", () => {
    const items: DailyItem[] = [
      { day: 5, amount: 4400, isInstallment: false, counts: false }, // aluguel
      { day: 3, amount: 300, isInstallment: false, counts: true },
    ];
    // (150×30 − 300) ÷ (30 − 11 + 1)
    expect(freeToSpendToday(150, 30, 11, items)).toBeCloseTo(210, 2);
  });
  it("o que já saiu hoje sai do livre de hoje (08/12)", () => {
    const items: DailyItem[] = [
      { day: 3, amount: 300, isInstallment: false, counts: true },
      { day: 11, amount: 40, isInstallment: false, counts: true }, // hoje
      { day: 11, amount: 500, isInstallment: false, counts: false }, // hoje, fora da meta
    ];
    // (150×30 − 300) ÷ 20 − 40
    expect(freeToSpendToday(150, 30, 11, items)).toBeCloseTo(170, 2);
  });
  it("caso real de 08/12: R$ 1.234,75 hoje vira 'passou R$ 1.356,01'", () => {
    const items: DailyItem[] = [
      { day: 1, amount: 2301.26, isInstallment: false, counts: true },
      { day: 15, amount: 5258.97, isInstallment: true, counts: true },
      { day: 8, amount: 1234.75, isInstallment: false, counts: true },
    ];
    expect(freeToSpendToday(150, 31, 8, items)).toBeCloseTo(-1356.01, 2);
  });
  it("estourou: fica negativo (tela mostra 'passou R$ X')", () => {
    const items: DailyItem[] = [{ day: 2, amount: 5000, isInstallment: false, counts: true }];
    expect(freeToSpendToday(150, 30, 30, items)).toBeCloseTo(-500, 2);
  });
});

describe("categoria conta pra meta diária", () => {
  const byId = new Map([
    ["usina", { countsForDailyGoal: false, parentId: null }],
    ["usina-custo", { countsForDailyGoal: true, parentId: "usina" }],
    ["mercado", { countsForDailyGoal: true, parentId: "alimentacao" }],
    ["alimentacao", { countsForDailyGoal: true, parentId: null }],
  ]);
  it("mãe fora tira a filha junto; sem categoria conta", () => {
    expect(countsForDailyGoal("usina-custo", byId)).toBe(false);
    expect(countsForDailyGoal("mercado", byId)).toBe(true);
    expect(countsForDailyGoal(null, byId)).toBe(true);
  });
});

describe("meta do mês (17/12: a meta nova vale pro mês inteiro em que mudou)", () => {
  // Como estão em prod: 150 lançada em 25/08 (meia-noite BRT) e 170 em 15/12 21h BRT (meia-noite UTC do 16).
  const goals = [
    { amount: 150, effectiveFrom: new Date("2026-08-25T03:00:00Z") },
    { amount: 170, effectiveFrom: new Date("2026-12-16T00:00:00Z") },
  ];
  it("dezembro inteiro usa 170, inclusive os dias antes da mudança", () => {
    expect(goalForMonth(goals, 2026, 12)).toBe(170);
  });
  it("novembro continua com 150", () => {
    expect(goalForMonth(goals, 2026, 11)).toBe(150);
  });
  it("agosto (mês em que a primeira meta entrou) já usa 150; julho não tem meta", () => {
    expect(goalForMonth(goals, 2026, 8)).toBe(150);
    expect(goalForMonth(goals, 2026, 7)).toBeNull();
  });
  it("meses seguintes herdam a última meta", () => {
    expect(goalForMonth(goals, 2027, 1)).toBe(170);
  });
  it("duas mudanças no mesmo mês: vale a última", () => {
    const g = [...goals, { amount: 180, effectiveFrom: new Date("2026-12-20T15:00:00Z") }];
    expect(goalForMonth(g, 2026, 12)).toBe(180);
    expect(goalForMonth(g, 2026, 11)).toBe(150);
  });
  it("meta lançada no dia 1º (meio-dia UTC do dia BR) vale para aquele mês, não o anterior", () => {
    const g = [{ amount: 200, effectiveFrom: new Date("2027-01-01T12:00:00Z") }];
    expect(goalForMonth(g, 2027, 1)).toBe(200);
    expect(goalForMonth(g, 2026, 12)).toBeNull();
  });
});
