import { useRef, useState } from 'react'
import {
  BarChart3,
  UsersRound,
  CircleCheckBig,
  PackageCheck,
  Timer,
  IndianRupee,
  X,
  ArrowUpRight,
} from 'lucide-react'
import { costs, defaults, pct, type Metrics, type Rates } from '../shared/metrics'

const count = (x: number) => x.toLocaleString('en-IN')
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
export function Report({ m }: { m: Metrics }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [rates, setRates] = useState<Rates>({ ...defaults })
  const bill = costs(m, rates)
  const cards = [
    {
      name: 'Contacted',
      value: count(m.contacted),
      hint: count(m.reached) + ' replied',
      Icon: UsersRound,
    },
    {
      name: 'Resolved',
      value: count(m.resolved),
      hint: count(m.returns) + ' returned',
      Icon: CircleCheckBig,
    },
    {
      name: 'Rescued',
      value: pct(m.rescued, m.total),
      hint: count(m.rescued) + ' of ' + count(m.total),
      Icon: PackageCheck,
    },
    {
      name: 'Median resolution',
      value: duration(m.median),
      hint: 'P90 ' + duration(m.p90),
      Icon: Timer,
    },
    {
      name: 'Cost per rescue',
      value: amount(bill.per),
      hint: 'Estimate · edit rates',
      Icon: IndianRupee,
    },
  ]
  return (
    <>
      <button
        className="metrics"
        onClick={() => dialog.current?.showModal()}
        aria-label="Open performance and cost report"
      >
        {cards.map(({ name, value, hint, Icon }) => (
          <span className="metric" key={name}>
            <span>
              <Icon size={15} />
              {name}
            </span>
            <b>{value}</b>
            <small>{hint}</small>
          </span>
        ))}
        <span className="see-report">
          <BarChart3 size={19} />
          Report <ArrowUpRight size={15} />
        </span>
      </button>
      <dialog className="report-modal" ref={dialog} aria-label="Performance report">
        <div className="report-head">
          <div className="row">
            <h2>Delivery performance</h2>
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
          <p className="report-lead">
            All {count(m.total)} distinct shipments · independent of inbox filters.{' '}
            {count(m.historical)} arrived in the feed more than 30 minutes after the failed attempt.
          </p>
          <div className="report-groups">
            <section className="report-group">
              <h4>Outreach &amp; engagement</h4>
              <div className="figures">
                {Object.entries({
                  'Openers within 30 min': pct(m.timely, m.total),
                  'Overdue first contact': count(m.overdue),
                  'Customer replies': count(m.reached),
                  'Reply rate among contacted': pct(m.reached, m.contacted),
                }).map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
            </section>
            <section className="report-group">
              <h4>Outcomes &amp; resolution time</h4>
              <div className="figures">
                {Object.entries({
                  'Provisional rescues': count(m.rescued),
                  'Confirmed returns': count(m.returns),
                  'Median resolution': duration(m.median),
                  'P90 resolution': duration(m.p90),
                }).map(([k, v]) => (
                  <div key={k} className={k === 'Provisional rescues' ? 'highlight' : ''}>
                    <small>{k}</small>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
            </section>
            <section className="report-group">
              <h4>Exceptions &amp; backlog</h4>
              <div className="figures">
                {Object.entries({
                  'Oldest unresolved': duration(m.oldest),
                  Handoffs: count(m.handoff),
                  'Polite closures': count(m.abuse),
                  'Opt-outs': count(m.opted),
                }).map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <b>{v}</b>
                  </div>
                ))}
              </div>
            </section>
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
            <div className="rates">
              {(Object.keys(fields) as (keyof Rates)[]).map((k) => (
                <label key={k}>
                  <span>{fields[k]}</span>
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
                </label>
              ))}
            </div>
            <div className="figures totals">
              <div>
                <small>Platform spend</small>
                <b>{amount(bill.spend)}</b>
              </div>
              <div>
                <small>Per rescue</small>
                <b>{amount(bill.per)}</b>
              </div>
              <div>
                <small>With labor per rescue</small>
                <b>{amount(bill.withLabor)}</b>
              </div>
            </div>
            <p
              className={
                'target-note ' +
                (bill.per === null ? 'neutral' : bill.per > 10 ? 'over' : 'within')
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
