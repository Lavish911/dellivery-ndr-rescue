import { useRef, useState } from 'react'
import {
  type LucideIcon,
  BarChart3,
  UsersRound,
  CircleCheckBig,
  PackageCheck,
  Timer,
  IndianRupee,
  X,
  ArrowUpRight,
} from 'lucide-react'
import { costs, defaults, pct, type Reports, type Rates } from '../shared/metrics'
import { count } from './display'

const amount = (n: number | null) =>
  n === null
    ? 'N/A'
    : '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const duration = (m: number | null) =>
  m === null
    ? 'N/A'
    : m < 1
      ? '<1 min'
      : m < 60
        ? Math.floor(m) + ' min'
        : m < 1440
          ? Math.floor(m / 60) + 'h ' + Math.floor(m % 60) + 'm'
          : Math.floor(m / 1440) + 'd ' + Math.floor((m / 60) % 24) + 'h'
const fields: Record<keyof Rates, string> = {
  model: 'Model · total',
  channel: 'Channel · per message',
  voice: 'Voice · total',
  infrastructure: 'Allocated infrastructure',
  labor: 'Labor · per assisted case',
}

function metric(Icon: LucideIcon, name: string, value: string, hint: string) {
  return (
    <span className="metric">
      <span>
        <Icon size={15} />
        {name}
      </span>
      <b>{value}</b>
      <small>{hint}</small>
    </span>
  )
}
export function Report({ reports }: { reports: Reports }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [rates, setRates] = useState<Rates>({ ...defaults })
  const [period, setPeriod] = useState<keyof Reports>('all')
  const [cohort, setCohort] = useState<keyof Reports['all']>('all')
  const m = reports[period][cohort]
  const periods = { all: 'All dates', today: 'Today', week: 'Last 7 days', month: 'Last 30 days' }
  const groups = { all: 'All imports', fresh: 'Fresh imports', historical: 'Historical imports' }
  const bill = costs(m, rates)
  return (
    <>
      <button
        className="metrics"
        onClick={() => dialog.current?.showModal()}
        aria-label="Open performance and cost report"
      >
        {metric(UsersRound, 'Contacted', count(m.contacted), count(m.reached) + ' replied')}
        {metric(CircleCheckBig, 'Resolved', count(m.resolved), count(m.returns) + ' returned')}
        {metric(
          PackageCheck,
          'Rescued',
          pct(m.rescued, m.total),
          count(m.rescued) + ' of ' + count(m.total),
        )}
        {metric(Timer, 'Median resolution', duration(m.median), 'P90 ' + duration(m.p90))}
        {metric(IndianRupee, 'Cost per rescue', amount(bill.per), 'Estimate · edit rates')}
        <span className="see-report">
          <BarChart3 size={19} />
          <span>
            Report
            {(cohort !== 'all' || period !== 'all') && (
              <small>
                {groups[cohort]} · {periods[period]}
              </small>
            )}
          </span>{' '}
          <ArrowUpRight size={15} />
        </span>
      </button>
      <dialog className="report-modal" ref={dialog} aria-label="Performance report">
        <div className="report-head">
          <div className="row">
            <div className="report-title-wrap">
              <h2>Delivery performance</h2>
              <span className="cohort-chip">{count(m.total)} shipments</span>
            </div>
            <button
              className="modal-close"
              onClick={() => dialog.current?.close()}
              aria-label="Close report"
            >
              <X size={17} />
            </button>
          </div>
        </div>
        <div className="report-body">
          <div className="report-controls">
            <label>
              First failed attempt · IST
              <select value={period} onChange={(e) => setPeriod(e.target.value as keyof Reports)}>
                {Object.entries(periods).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Import timing
              <select
                value={cohort}
                onChange={(e) => setCohort(e.target.value as keyof Reports['all'])}
              >
                {Object.entries(groups).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v} · {count(reports[period][k as keyof Reports['all']].total)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="report-lead">
            {count(m.total)} distinct shipments, independent of inbox filters. Fresh imports arrived
            within 30 minutes of the first failure. Historical imports arrived later. Rescue and
            timely contact percentages use all shipments in this selection.
          </p>
          {m.due > 0 && (
            <p className="timer-warning" role="status">
              {count(m.due)} silent chats due for a reminder or handoff. Check the scheduled worker
              if this persists.
            </p>
          )}
          <div className="report-hero">
            {[
              [
                'rescue',
                'Provisional rescues',
                count(m.rescued),
                'Cohort rescues',
                pct(m.rescued, m.total),
              ],
              ['rto', 'Confirmed returns', count(m.returns), 'Resolved total', count(m.resolved)],
              ['sla', 'Median resolution', duration(m.median), 'P90 resolution', duration(m.p90)],
            ].map(([type, name, value, label, stat]) => (
              <div key={type} className={'hero-metric ' + type}>
                <small>{name}</small>
                <b>{value}</b>
                <div className="hero-sub">
                  <span>{label}</span>
                  <strong>{stat}</strong>
                </div>
              </div>
            ))}
          </div>
          <div className="report-ledgers">
            {Object.entries({
              'Outreach & engagement': {
                'Openers within 30 min': pct(m.timely, m.total),
                'Overdue first contact': count(m.overdue),
                'Customer replies': count(m.reached),
                'Reply rate among contacted': pct(m.reached, m.contacted),
              },
              'Exceptions & backlog': {
                'Oldest unresolved': duration(m.oldest),
                'Follow-ups due': count(m.due),
                Handoffs: count(m.handoff),
                'Polite closures': count(m.abuse),
                'Opt-outs': count(m.opted),
              },
            }).map(([name, rows]) => (
              <section className="report-ledger" key={name}>
                <div className="ledger-head">
                  <h4>{name}</h4>
                  <span>Value</span>
                </div>
                <div className="ledger-rows">
                  {Object.entries(rows).map(([k, v]) => (
                    <div className="ledger-row" key={k}>
                      <small>{k}</small>
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <p className="report-note">
            Rescues count verified slot, address and payment changes, excluding later returns.
            Resolution starts at the failed attempt. Final delivery, RTO rate and re-attempt success
            need delivery outcomes and the full COD cohort.
          </p>
          <div className="cost-panel">
            <h3>Cost per rescue · estimate in ₹</h3>
            <p>
              Enter costs for this cohort. Zero defaults assume no billable spend. Includes all{' '}
              {count(m.outbound)} outbound messages and {count(m.manual)} operator replies within
              them. Rates apply to this view only.
            </p>
            <div className="cost-split">
              <div className="rates">
                {(Object.keys(fields) as (keyof Rates)[]).map((k) => (
                  <label key={k}>
                    <span>{fields[k]}</span>
                    <div className="rate-input">
                      <span className="currency-mark" aria-hidden="true">
                        ₹
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={rates[k] || ''}
                        placeholder="0.00"
                        onChange={(e) =>
                          setRates({ ...rates, [k]: Math.max(0, Number(e.target.value) || 0) })
                        }
                      />
                    </div>
                  </label>
                ))}
              </div>
              <div className="figures totals">
                <div className="total-hero">
                  <small>Per rescue</small>
                  <b>{amount(bill.per)}</b>
                </div>
                <div className="total-row">
                  <small>Platform spend</small>
                  <b>{amount(bill.spend)}</b>
                </div>
                <div className="total-row">
                  <small>With labor per rescue</small>
                  <b>{amount(bill.withLabor)}</b>
                </div>
              </div>
            </div>
            <p
              className={
                'target-note ' + (bill.per === null ? 'neutral' : bill.per > 10 ? 'over' : 'within')
              }
            >
              {count(m.assisted)} operator-assisted shipments · {amount(bill.labor)} estimated
              labor.{' '}
              {bill.per === null
                ? 'No verified rescues yet.'
                : bill.per > 10
                  ? 'Above ₹10. Review the largest costs and spending on unresolved cases.'
                  : 'Within the ₹10 target at these rates.'}
            </p>
          </div>
        </div>
      </dialog>
    </>
  )
}
