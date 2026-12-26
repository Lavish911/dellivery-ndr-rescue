// Count shipments once, even if the TMS produces another report for an AWB.
export type RecordRow = {
  awb: string
  attempted_at: string
  opened: string | null
  answered: string | null
  resolved: string | null
  outcome: string | null
  outbound: number
  manual: number
  assisted: boolean
  opted: boolean
  handoff: boolean
  abuse: boolean
  historical: boolean
  due?: boolean
}
export type Rates = {
  model: number
  channel: number
  voice: number
  infrastructure: number
  labor: number
}
export const defaults: Rates = { model: 0, channel: 0, voice: 0, infrastructure: 0, labor: 0 }
export const pct = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(2).replace(/\.?0+$/, '') + '%' : 'N/A'
const time = (s: string) => new Date(s).getTime()
const minutes = (s: string, t: number) => Math.max(0, (t - time(s)) / 60000)
export function metrics(rows: RecordRow[], now = Date.now()) {
  const groups = new Map<string, RecordRow[]>()
  for (const r of rows) {
    const group = groups.get(r.awb) ?? []
    group.push(r)
    groups.set(r.awb, group)
  }
  let contacted = 0,
    reached = 0,
    resolved = 0,
    rescued = 0,
    returns = 0,
    timely = 0,
    historical = 0,
    assisted = 0,
    outbound = 0,
    manual = 0,
    opted = 0,
    abuse = 0,
    handoff = 0,
    overdue = 0,
    due = 0
  const times: number[] = [],
    ages: number[] = []
  for (const g of groups.values()) {
    g.sort((a, b) => time(a.attempted_at) - time(b.attempted_at))
    const first = g[0]
    if (first.historical) historical++
    const opened = g.filter((r) => r.opened).map((r) => time(r.opened!))
    if (opened.length) {
      contacted++
      if (minutes(first.attempted_at, Math.min(...opened)) <= 30) timely++
    }
    if (g.some((r) => r.answered)) reached++
    if (g.some((r) => r.assisted)) assisted++
    if (g.some((r) => r.opted)) opted++
    if (g.some((r) => r.abuse)) abuse++
    if (g.some((r) => r.handoff)) handoff++
    if (g.some((r) => r.due)) due++
    for (const r of g) {
      outbound += r.outbound
      manual += r.manual
    }
    const done = g
      .filter((r) => r.resolved && r.outcome)
      .sort((a, b) => time(b.resolved!) - time(a.resolved!))[0]
    if (done) {
      resolved++
      if (done.outcome === 'rto') returns++
      else if (['address', 'payment-mode', 'reattempt'].includes(done.outcome!)) rescued++
      times.push(minutes(first.attempted_at, time(done.resolved!)))
    } else {
      const age = minutes(first.attempted_at, now)
      ages.push(age)
      if (!opened.length && age > 30 && !g.some((r) => r.opted)) overdue++
    }
  }
  times.sort((a, b) => a - b)
  const quantile = (p: number) => {
    if (!times.length) return null
    const pos = (times.length - 1) * p,
      low = Math.floor(pos)
    return times[low] + (times[Math.ceil(pos)] - times[low]) * (pos - low)
  }
  return {
    total: groups.size,
    contacted,
    reached,
    resolved,
    rescued,
    returns,
    timely,
    historical,
    assisted,
    outbound,
    manual,
    opted,
    abuse,
    handoff,
    overdue,
    due,
    median: quantile(0.5),
    p90: quantile(0.9),
    oldest: ages.length ? Math.max(...ages) : null,
  }
}
export type Metrics = ReturnType<typeof metrics>

// Bucket by the first failed attempt in India. Keep every subsequent event
// for the AWB, including a later return that supersedes a provisional rescue.
export function reports(rows: RecordRow[], now = Date.now()) {
  const first = new Map<string, RecordRow>()
  for (const row of rows) {
    const prev = first.get(row.awb)
    if (!prev || time(row.attempted_at) < time(prev.attempted_at)) first.set(row.awb, row)
  }
  const day = 86400000
  const offset = 330 * 60000
  const midnight = Math.floor((now + offset) / day) * day - offset
  function period(start: number) {
    const group = rows.filter((r) => time(first.get(r.awb)!.attempted_at) >= start)
    return {
      all: metrics(group, now),
      fresh: metrics(
        group.filter((r) => !first.get(r.awb)!.historical),
        now,
      ),
      historical: metrics(
        group.filter((r) => first.get(r.awb)!.historical),
        now,
      ),
    }
  }
  return {
    all: period(-Infinity),
    today: period(midnight),
    week: period(midnight - 6 * day),
    month: period(midnight - 29 * day),
  }
}
export type Reports = ReturnType<typeof reports>
export function costs(m: Metrics, r: Rates) {
  const spend = r.model + r.voice + r.infrastructure + r.channel * m.outbound
  const labor = r.labor * m.assisted
  return {
    spend,
    labor,
    per: m.rescued ? spend / m.rescued : null,
    withLabor: m.rescued ? (spend + labor) / m.rescued : null,
  }
}
