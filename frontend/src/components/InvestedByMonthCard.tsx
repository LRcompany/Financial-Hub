import { Coins } from 'lucide-react'
import type { WealthOverview } from '../lib/api'
import { SmoothLineChart } from './SmoothLineChart'
import { MonthDelta } from './MonthDelta'
import { CardHeader } from './CardHeader'
import { Money } from './Money'
import { currency } from '../lib/format'
import styles from '../styles/cards.module.css'

/**
 * "Investido por mês" — aporte do mês (variação do valor investido, sem conta
 * corrente), rendimento do mês e o gráfico mês a mês. Era só do Dashboard;
 * desde 17/12 também aparece em Patrimônio (Luiz: "por que em patrimônio não
 * tenho a área do que foi aportado no mês?").
 */
export function InvestedByMonthCard({ wealth, href }: { wealth: WealthOverview; href?: string }) {
  return (
    <div className={`${styles.card} ${styles.fullWidth}`}>
      <CardHeader icon={Coins} title="Investido por mês" href={href} />
      <div className={styles.heroValue} style={{ fontSize: '1.6rem' }}>
        <Money>{`${(wealth.investedThisMonth ?? 0) < 0 ? '−' : ''}R$ ${currency(Math.abs(wealth.investedThisMonth ?? 0))}`}</Money>
      </div>
      <div className={styles.chartMeta}>
        <span>{(wealth.investedThisMonth ?? 0) < 0 ? 'Resgatado este mês (saiu mais do que entrou)' : 'Investido este mês'}</span>
        {/* Variação % só entre dois meses positivos — com resgate
            (valor negativo) a porcentagem não quer dizer nada. */}
        {wealth.investedLastMonth != null && wealth.investedLastMonth > 0 && (wealth.investedThisMonth ?? 0) > 0 && (
          <MonthDelta current={wealth.investedThisMonth ?? 0} previous={wealth.investedLastMonth} />
        )}
      </div>
      {/* Rendimento do mês (20/11, Luiz): carteira no fim − no início − aporte
          (− saldo inicial de corretora nova), sem conta corrente — fecha exato. */}
      {wealth.returnThisMonth != null && wealth.portfolioStart != null && wealth.portfolioEnd != null && (
        <div className={styles.chartMeta} title={`Carteira sem conta corrente: R$ ${currency(wealth.portfolioEnd)} − R$ ${currency(wealth.portfolioStart)} − aporte R$ ${currency(wealth.investedThisMonth ?? 0)}${wealth.initialBalanceThisMonth ? ` − saldo inicial R$ ${currency(wealth.initialBalanceThisMonth)}` : ''} = R$ ${currency(wealth.returnThisMonth)}`}>
          <span>
            Rendimento do mês{' '}
            <Money>{`${wealth.returnThisMonth < 0 ? '−' : '+'}R$ ${currency(Math.abs(wealth.returnThisMonth))}`}</Money>
          </span>
          <span>
            carteira sem conta corrente <Money>{`R$ ${currency(wealth.portfolioStart)}`}</Money> → <Money>{`R$ ${currency(wealth.portfolioEnd)}`}</Money>
          </span>
        </div>
      )}
      {wealth.investedByMonth.length >= 2 ? (
        <SmoothLineChart
          values={wealth.investedByMonth.map((e) => e.value)}
          labels={wealth.investedByMonth.map((e) => e.label)}
          breakdowns={wealth.investedByMonth.map((e) => e.breakdown)}
          gradientId="investedByMonthGradient"
          className={styles.evolutionChart}
        />
      ) : (
        <div className={styles.emptyState}>Ainda sem histórico suficiente pra montar o gráfico.</div>
      )}
      <div className={styles.chartMeta}>
        <span>últimos meses com dado</span>
      </div>
    </div>
  )
}
