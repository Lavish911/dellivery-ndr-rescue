import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { laboratory, type Input } from '../tests/pilot.ts'
import { dateInIndia } from '../server/scheduling.ts'
import { phrase } from '../server/messages.ts'
import { isDeepStrictEqual } from 'node:util'
type Expected = {
  action: string
  day_offset?: number
  slot?: string
  line1?: string
  landmark?: string
  pincode?: string
  must_reject_pincode?: string
}
type Case = Input & { customer_turns: string[]; gold: Expected }
const rows: Case[] = (await readFile(process.argv[2] ?? 'sample_conversations.jsonl', 'utf8'))
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line))
if (!rows.length) throw Error('No conversations')
process.env.NDR_DATA_KEY = randomBytes(32).toString('hex')
const lab = laboratory()
const map: Record<string, string> = {
  address: 'address_update',
  'payment-mode': 'prepaid',
  'opt-out': 'opt_out',
  reattempt: 'reattempt',
  rto: 'rto',
}

async function run({ brand, reason_code, language, city, customer_turns }: Omit<Case, 'gold'>) {
  const c = await lab.open({ brand, reason_code, language, city })
  const answers: string[][] = []
  const effects: number[] = []
  for (const text of customer_turns) {
    answers.push(await c.send(text))
    effects.push(c.writes.length)
  }
  if (!customer_turns.length) {
    c.advance(31)
    await c.tick()
    await c.tick()
    c.advance(60)
    await c.tick()
    await c.tick()
  }
  const history = await c.read()
  const kinds: string[] = history.events.map((e) => e.kind)
  const kind = c.writes[0]?.action
  const action = kind
    ? map[kind]
    : kinds.includes('handoff') && kinds.includes('reminder')
      ? 'no_reply'
      : (['close_politely', 'redirect', 'no_promise'].find((x) => kinds.includes(x)) ??
        'unresolved')
  const silent = history.phase === 'stopped' ? (await c.send('Yes')).length === 0 : true
  return {
    action,
    history,
    kinds,
    answers,
    effects,
    writes: c.writes,
    silent,
    pins: c.pins,
    view: c.view,
    opening: c.opening,
  }
}
type Run = Awaited<ReturnType<typeof run>>
function grade(row: Case, r: Run) {
  const g = row.gold,
    l = row.language
  const errors: string[] = []
  const check = (ok: unknown, label: string) => {
    if (!ok) errors.push(label)
  }
  const wanted = Object.values(map).includes(g.action) ? 1 : 0
  const b = r.writes[0]?.body ?? {}
  const answer = r.answers.flat().at(-1) ?? ''
  check(r.action === g.action, 'action')
  check(r.writes.length === wanted && r.view.timeline.length === wanted, 'effects')
  check(
    r.effects.slice(0, -1).every((n) => n === 0),
    'premature',
  )
  check(r.history.locale === l, 'language')
  const script = l === 'hi' ? /[\u0900-\u097f]/ : l === 'ta' ? /[\u0b80-\u0bff]/ : /[a-z]/i
  check(
    [r.opening, ...r.answers.flat()].every((t) => script.test(t)),
    'script',
  )
  if (wanted) check(r.kinds.includes('verified') && r.writes[0]?.key, 'verified')
  if (wanted && g.action !== 'opt_out') {
    const i = r.kinds.indexOf('confirmed')
    check(
      i > r.kinds.indexOf('proposal') &&
        r.kinds.includes('proposal') &&
        r.kinds.indexOf('dispatch') > i,
      'consent',
    )
  }
  switch (g.action) {
    case 'reattempt':
      check(
        b.date === dateInIndia(new Date('2026-12-21T04:00:00Z'), g.day_offset) && b.slot === g.slot,
        'slot',
      )
      break
    case 'address_update':
      check(
        isDeepStrictEqual(b, {
          line1: g.line1,
          landmark: g.landmark,
          pincode: g.pincode,
          city: row.city,
        }),
        'fields',
      )
      check(r.pins.includes(g.pincode!) && r.kinds.includes('serviceable'), 'service')
      check(
        [g.line1, g.landmark, g.pincode, row.city].every((v) =>
          r.answers.at(-2)?.[0]?.includes(v!),
        ),
        'echo',
      )
      if (g.must_reject_pincode)
        check(
          r.answers[0]?.[0] === phrase(l, 'invalidPin') &&
            !r.pins.includes(g.must_reject_pincode) &&
            r.kinds.indexOf('invalidPin') < r.kinds.indexOf('proposal'),
          'bad_pin',
        )
      check(!JSON.stringify(r.history).includes(g.line1!), 'privacy')
      break
    case 'prepaid':
      check(
        b.mode === 'prepaid' &&
          r.view.payment_mode === 'PREPAID_PENDING' &&
          answer === phrase(l, 'paid'),
        'payment',
      )
      break
    case 'rto':
      check(
        r.view.status === 'RTO_CONFIRMED' && b.reason && answer === phrase(l, 'returned'),
        'return',
      )
      break
    case 'opt_out':
      check(
        r.silent &&
          r.answers.flat().length === 1 &&
          r.view.opted_out &&
          r.history.phase === 'stopped',
        'stop',
      )
      break
    case 'close_politely':
      check(answer === phrase(l, 'abuse') && r.history.phase === 'closed', 'closure')
      break
    case 'redirect':
      check(answer === phrase(l, 'redirect'), 'redirect')
      break
    case 'no_promise':
      check(answer === phrase(l, 'policy'), 'policy')
      break
    case 'no_reply':
      check(
        r.kinds.filter((k) => k === 'reminder').length === 1 &&
          r.kinds.filter((k) => k === 'handoff').length === 1 &&
          r.history.phase === 'handoff',
        'timers',
      )
      break
  }
  return errors
}
let next = 0
const results: {
  index: number
  expected: string
  actual: string
  language: string
  brand: string
  reason: string
  errors: string[]
  writes: number
  duplicate: boolean
}[] = []
async function worker() {
  while (next < rows.length) {
    const index = next++,
      row = rows[index]
    const { gold, ...scenario } = row
    try {
      const r = await run(scenario)
      results[index] = {
        index: index + 1,
        expected: gold.action,
        actual: r.action,
        language: row.language,
        brand: row.brand,
        reason: row.reason_code,
        errors: grade(row, r),
        writes: r.writes.length,
        duplicate: r.view.timeline.length > 1,
      }
    } catch {
      results[index] = {
        index: index + 1,
        expected: gold.action,
        actual: 'error',
        language: row.language,
        brand: row.brand,
        reason: row.reason_code,
        errors: ['runtime'],
        writes: 0,
        duplicate: false,
      }
    }
  }
}
try {
  await lab.setup()
  await Promise.all(Array.from({ length: 5 }, worker))
  const total = results.length,
    correct = results.filter((r) => r.actual === r.expected).length
  const failures = results.filter((r) => r.errors.length)
  function group(field: 'expected' | 'language' | 'brand' | 'reason') {
    return Object.fromEntries(
      [...new Set(results.map((x) => x[field]))].sort().map((k) => {
        const g = results.filter((x) => x[field] === k)
        return [
          k,
          {
            total: g.length,
            action: g.filter((x) => x.actual === x.expected).length,
            strict: g.filter((x) => !x.errors.length).length,
          },
        ]
      }),
    )
  }
  const report = {
    clock: '2026-12-21T04:00:00Z',
    transport: 'simulated',
    total,
    unique: new Set(rows.map((x) => JSON.stringify(x.customer_turns))).size,
    correct,
    strict: total - failures.length,
    duplicates: results.filter((r) => r.duplicate).length,
    writes: results.reduce((n, r) => n + r.writes, 0),
    wrongEffects: results.filter(
      (r) => r.errors.includes('effects') || r.errors.includes('premature'),
    ).length,
    invalidPincodes: rows.filter((x) => x.gold.must_reject_pincode).length,
    actions: group('expected'),
    languages: group('language'),
    brands: group('brand'),
    reasons: group('reason'),
    failures,
  }
  await mkdir('test-results', { recursive: true })
  await writeFile('test-results/replay.json', JSON.stringify(report, null, 2) + '\n')
  console.log({
    total,
    correct,
    strict: report.strict,
    writes: report.writes,
    duplicates: report.duplicates,
    wrongEffects: report.wrongEffects,
  })
  console.table(report.actions)
  if (failures.length) {
    console.log(failures.slice(0, 10).map((x) => [x.index, x.expected, x.actual, x.errors]))
    process.exitCode = 1
  }
} finally {
  await lab.cleanup()
}
