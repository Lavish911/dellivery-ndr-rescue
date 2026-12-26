import { Desk, operator, type Assignment } from './Desk'
import { Report } from './Report'
import './styles.css'
import './desk.css'
import './views.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowUpDown,
  Compass,
  MapPinCheck,
  CalendarCheck,
  BadgeCheck,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Copy,
  Globe2,
  Headset,
  Info,
  MessageCircle,
  Package,
  PackageOpen,
  RefreshCw,
  Search,
  SendHorizontal,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import { languages, reasons, type Conversation, type Inbox } from '../shared/reasons'

const format = (s: string, day = false) =>
  new Date(s)
    .toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      ...(day ? { day: 'numeric', month: 'short' as const } : {}),
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .replace('am', 'AM')
    .replace('pm', 'PM')
const count = (n: number) => n.toLocaleString('en-IN')
const reasonName = (reason: string) => reasons[reason as keyof typeof reasons] ?? 'Needs review'
const langName = (c: Conversation) => languages[c.language ?? ''] ?? 'Ask customer'
const limit = 30

function Brand({ brand }: { brand: string }) {
  const initials = brand
    .replace(/^The /, '')
    .split(' ')
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
  return (
    <span className={'monogram color' + ((brand.charCodeAt(0) + brand.length) % 6)}>
      {initials.toUpperCase()}
    </span>
  )
}

const ageOf = (c: Conversation) => {
  const t = (Date.now() - Date.parse(c.attempted_at)) / 60000
  return t < 30 ? 'Under 30 min' : t < 120 ? '30 min – 2 h' : t < 1440 ? '2 h – 24 h' : 'Over 24 h'
}
const overdue = (c: Conversation) =>
  !c.contacted && c.phase === 'collecting' && ageOf(c) !== 'Under 30 min'
function Pick({
  name,
  value,
  values,
  names = {},
  set,
}: {
  name: string
  value: string
  values: string[]
  names?: Record<string, string>
  set: (v: string) => void
}) {
  return (
    <label>
      <select aria-label={name} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{name}</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {names[v] ?? v}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
const views = {
  All: () => true,
  'Needs desk': (c: Conversation) =>
    c.failed ||
    ['review', 'handoff', 'draft', 'consented'].includes(c.phase) ||
    (c.owner !== 'agent' && ['collecting', 'confirming'].includes(c.phase)),
  'Awaiting yes': (c: Conversation) => c.phase === 'confirming',
  Resolved: (c: Conversation) => ['scheduled', 'updated', 'returned', 'prepaid'].includes(c.phase),
}

function Cases({ items, choose }: { items: Conversation[]; choose: (item: Conversation) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const examples = [
    {
      icon: MapPinCheck,
      title: 'Hindi address correction',
      detail: 'See an unserved PIN, a correction and a verified address update in Hindi.',
      item: items.find(
        (c) => c.id === '26ff4798-ad65-4857-bdc6-e7b035b87e0e' && c.phase === 'updated',
      ),
    },
    {
      icon: CalendarCheck,
      title: 'Recovered booking',
      detail: 'Follow the interrupted request through recovery to one verified booking.',
      item: items.find(
        (c) => c.id === '2b585ad3-ef60-40be-8574-96ea462cd42c' && c.phase === 'scheduled',
      ),
    },
    {
      icon: Headset,
      title: 'Operator takeover',
      detail: 'Trace the desk proposal, customer consent and operator approval.',
      item: items.find(
        (c) => c.id === 'ea9a80cf-c64c-414e-ad80-a4f244f1e23d' && c.phase === 'scheduled',
      ),
    },
  ]
  const fresh = items.find(
    (c) =>
      c.reason === 'ADDRESS_ISSUE' &&
      c.language === 'hi' &&
      !c.contacted &&
      c.owner === 'agent' &&
      c.phase === 'collecting',
  )
  function open(item: Conversation) {
    dialog.current?.close()
    choose(item)
  }
  return (
    <>
      <button className="explore" onClick={() => dialog.current?.showModal()}>
        <Compass size={15} />
        Explore cases
      </button>
      <dialog className="case-dialog" ref={dialog} aria-label="Explore delivery cases">
        <div className="row">
          <h2>Explore delivery cases</h2>
          <button aria-label="Close cases" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <p>Open a completed shipment to inspect its chat and delivery activity.</p>
        {examples.map(({ item, icon: Icon, title, detail }) => (
          <button
            key={title}
            className="example"
            disabled={!item}
            onClick={() => item && open(item)}
          >
            <Icon size={21} />
            <span>
              <b>{title}</b>
              <small>{item ? detail : 'This example is unavailable in this inbox.'}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        <div className="try-case">
          <b>Try a Hindi PIN check</b>
          <p>
            Open a fresh sandbox chat. Use the sample address, send it, then correct the PIN.
            Confirming updates the sandbox shipment.
          </p>
          <button disabled={!fresh} onClick={() => fresh && open(fresh)}>
            {fresh ? 'Open Hindi chat' : 'No fresh Hindi address cases'}
          </button>
        </div>
      </dialog>
    </>
  )
}
function Queue({
  all,
  selected,
  choose,
}: {
  all: Conversation[]
  selected?: string
  choose: (c: Conversation) => void
}) {
  const [q, setQ] = useState('')
  const [reason, setReason] = useState('')
  const [language, setLanguage] = useState('')
  const [brand, setBrand] = useState('')
  const [status, setStatus] = useState('')
  const [age, setAge] = useState('')
  const [owner, setOwner] = useState('')
  const [problem, setProblem] = useState('')
  const [filters, setFilters] = useState(false)
  const [page, setPage] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<keyof typeof views>('All')
  const [order, setOrder] = useState('priority')
  const matches = useMemo(
    () =>
      all.filter(
        (c) =>
          (!brand || c.brand === brand) &&
          (!status || c.phase === status) &&
          (!owner || c.owner === owner || (owner === 'staff' && c.owner.startsWith('Desk '))) &&
          (!age || ageOf(c) === age) &&
          (!problem || (problem === 'errors' ? c.failed || c.phase === 'review' : overdue(c))) &&
          (!reason || c.reason === reason) &&
          (!language || langName(c) === language) &&
          (c.awb + ' ' + c.brand).toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [all, q, reason, language, brand, status, age, owner, problem],
  )
  const filtered = useMemo(() => {
    const rows = matches.filter(views[view])
    if (order !== 'priority')
      rows.sort(
        (a, b) => (order === 'newest' ? -1 : 1) * a.attempted_at.localeCompare(b.attempted_at),
      )
    return rows
  }, [matches, view, order])
  const pages = Math.max(1, Math.ceil(filtered.length / limit))
  const number = Math.min(page, pages - 1)
  const isFiltered = !!(language || reason || brand || status || age || owner || problem)
  function reset() {
    setView('All')
    setOrder('priority')
    setQ('')
    setReason('')
    setLanguage('')
    setAge('')
    setStatus('')
    setBrand('')
    setOwner('')
    setProblem('')
    setPage(0)
  }
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [number, reason, language, q, view, order, brand, status, age, owner, problem])
  return (
    <aside className="queue" aria-label="Delivery reports">
      <div className="controls">
        <div className="title">
          <h1>Delivery inbox</h1>
          <span className="quantity">{count(filtered.length)}</span>
        </div>
        <div className="searchline">
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search by AWB or brand"
              placeholder="Search AWB or brand"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(0)
              }}
            />
            {q && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  setQ('')
                  setPage(0)
                }}
              >
                <X size={15} />
              </button>
            )}
          </label>
          <button
            className={'square ' + (isFiltered || filters ? 'on' : '')}
            data-filtered={isFiltered || undefined}
            aria-label="Filter conversations"
            aria-expanded={filters}
            onClick={() => setFilters(!filters)}
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
        {filters && (
          <div className="filters">
            <label>
              <select
                aria-label="Failure reason"
                value={reason}
                onChange={(e) => {
                  setPage(0)
                  setReason(e.target.value)
                }}
              >
                <option value="">All reasons</option>
                {Object.entries(reasons).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
            <label>
              <select
                aria-label="Language"
                value={language}
                onChange={(e) => {
                  setPage(0)
                  setLanguage(e.target.value)
                }}
              >
                <option value="">All languages</option>
                {[...Object.values(languages), 'Ask customer'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
            <Pick
              name="Brand"
              value={brand}
              values={[...new Set(all.map((x) => x.brand))].sort()}
              set={(v) => {
                setBrand(v)
                setPage(0)
              }}
            />
            <Pick
              name="Status"
              value={status}
              values={Object.keys(labels)}
              names={labels}
              set={(v) => {
                setStatus(v)
                setPage(0)
              }}
            />
            <Pick
              name="Assignee"
              value={owner}
              values={[
                'agent',
                'desk',
                'staff',
                ...new Set(all.map((x) => x.owner).filter((o) => o.startsWith('Desk '))),
              ]}
              names={{ agent: 'Agent', desk: 'Waiting for desk', staff: 'Any operator' }}
              set={(v) => {
                setOwner(v)
                setPage(0)
              }}
            />
            <Pick
              name="Age"
              value={age}
              values={['Under 30 min', '30 min – 2 h', '2 h – 24 h', 'Over 24 h']}
              set={(v) => {
                setAge(v)
                setPage(0)
              }}
            />
            <Pick
              name="Exceptions"
              value={problem}
              values={['errors', 'late']}
              names={{ errors: 'Write issues', late: 'Overdue contact' }}
              set={(v) => {
                setProblem(v)
                setPage(0)
              }}
            />
          </div>
        )}
        <div className="queue-views" role="group" aria-label="Inbox views">
          {(Object.keys(views) as (keyof typeof views)[]).map((name) => (
            <button
              key={name}
              aria-pressed={view === name}
              onClick={() => {
                setView(name)
                setPage(0)
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="sort">
          {isFiltered || q || view !== 'All' || order !== 'priority' ? (
            <button onClick={reset}>Reset filters</button>
          ) : (
            <span>All reports</span>
          )}
          <label className="sort-order">
            <ArrowUpDown size={12} />
            <select
              aria-label="Sort reports"
              value={order}
              onChange={(e) => {
                setOrder(e.target.value)
                setPage(0)
              }}
            >
              <option value="priority">Desk priority first</option>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
            <ChevronDown size={12} />
          </label>
        </div>
      </div>
      <div className="reports" ref={list}>
        {filtered.slice(number * limit, (number + 1) * limit).map((c) => (
          <button
            key={c.id}
            aria-current={c.id === selected}
            className={
              'report ' +
              (c.failed || c.phase === 'review' ? 'attention' : c.owner !== 'agent' ? 'manual' : '')
            }
            onClick={() => choose(c)}
          >
            <Brand brand={c.brand} />
            <span className="summary">
              <span className="row">
                <strong>{c.brand}</strong>
                <span className="attempt-chip">Att. {c.attempt_no}</span>
                <time>{format(c.attempted_at, true).split(',')[0]}</time>
              </span>
              <span className="awb-line">
                <span className="awb">{c.awb}</span>
                <span className="lang-chip">{langName(c)}</span>
              </span>
              <span className="meta">
                <span className={'tag ' + c.reason}>
                  {c.phase === 'collecting' ? reasonName(c.reason) : labels[c.phase] || c.phase}
                </span>
                <span
                  className={
                    'flag ' +
                    (c.failed ? 'issue' : c.owner !== 'agent' ? 'owner' : overdue(c) ? 'late' : '')
                  }
                >
                  {c.failed
                    ? 'Write issue'
                    : c.owner !== 'agent'
                      ? c.owner === 'desk'
                        ? 'Desk'
                        : c.owner
                      : overdue(c)
                        ? 'Overdue'
                        : ''}
                </span>
              </span>
            </span>
          </button>
        ))}
        {!filtered.length && (
          <div className="empty">
            <PackageOpen size={30} />
            <strong>{all.length ? 'No matches' : 'No open shipments'}</strong>
            {all.length > 0 && <button onClick={reset}>Clear search and filters</button>}
          </div>
        )}
      </div>
      <div className="pagination">
        <span>
          {filtered.length
            ? count(number * limit + 1) +
              '–' +
              count(Math.min((number + 1) * limit, filtered.length))
            : '0'}{' '}
          of {count(filtered.length)}
        </span>
        <button disabled={!number} aria-label="Previous page" onClick={() => setPage(number - 1)}>
          <ChevronLeft size={18} />
        </button>
        <button
          disabled={number + 1 >= pages}
          aria-label="Next page"
          onClick={() => setPage(number + 1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
    </aside>
  )
}

type Chat = Assignment & {
  preview?: string
  draftToken?: string
  importedAt: string
  preparedAt: string
  phase: string
  version: number
  locale: string
  available: string[]
  proposal: { date?: string; slot?: string; kind?: string }
  events: { actor: string; kind: string; seq: string; detail: string; at: string; ref: string }[]
  related: {
    attempt_no: number
    attempted_at: string
    imported_at: string
    reason: string
    status: string
    phase: string
    events: Omit<Chat['events'][number], 'ref'>[]
  }[]
}
const labels: Record<string, string> = {
  collecting: 'Open',
  draft: 'Operator review',
  consented: 'Ready to apply',
  confirming: 'Awaiting confirmation',
  scheduled: 'Re-attempt scheduled',
  stopped: 'Opted out',
  review: 'Desk review needed',
  writing: 'Verifying change',
  updated: 'Address updated',
  returned: 'Return confirmed',
  prepaid: 'Payment link sent',
  closed: 'Chat closed',
  handoff: 'Assigned to desk',
}
const controls: Record<string, string[]> = {
  en: [
    'Yes, correct',
    'Change',
    'Pay online',
    'Return it',
    'I need a human',
    'morning',
    'afternoon',
    'evening',
    'Confirm slot',
    'Change slot',
    'Confirm',
    'Check details',
  ],
  hinglish: [
    'Haan sahi hai',
    'Nahi',
    'UPI link bhejo',
    'Wapas bhejo',
    'Agent se baat',
    'subah',
    'dopahar',
    'shaam',
    'Slot confirm',
    'Slot badlein',
    'Confirm karein',
    'Badlein',
  ],
  hi: [
    'हाँ, सही है',
    'नहीं',
    'ऑनलाइन भुगतान',
    'वापस भेजें',
    'एजेंट से बात करें',
    'सुबह',
    'दोपहर',
    'शाम',
    'समय पक्का करें',
    'समय बदलें',
    'पुष्टि करें',
    'बदलें',
  ],
  ta: [
    'ஆம், சரி',
    'இல்லை',
    'ஆன்லைனில் செலுத்த',
    'திருப்பி அனுப்ப',
    'ஊழியர் உதவி',
    'காலை',
    'மதியம்',
    'மாலை',
    'நேரத்தை உறுதி செய்',
    'நேரத்தை மாற்று',
    'உறுதி செய்',
    'மாற்று',
  ],
}
function Detail({
  c,
  visible,
  back,
  update,
}: {
  c: Conversation
  visible: boolean
  back: () => void
  update: (id: string, phase: string) => void
}) {
  const [details, setDetails] = useState(false)
  const [copied, setCopied] = useState(false)
  const [draft, setDraft] = useState('')
  const composer = useRef<HTMLInputElement>(null)
  const [chat, setChat] = useState<Chat>()
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const bottom = useRef<HTMLDivElement>(null)
  async function load(signal?: AbortSignal, passive = false) {
    const seq = ++request.current
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id, open: !passive, operator, draftToken: chat?.draftToken }),
        signal,
      })
      if (!r.ok) throw Error()
      const value: Chat = await r.json()
      if (signal?.aborted || seq !== request.current) return
      setChat((prev) =>
        passive &&
        prev?.version === value.version &&
        prev?.events.at(-1)?.seq === value.events.at(-1)?.seq &&
        JSON.stringify(prev.related) === JSON.stringify(value.related) &&
        prev?.phase === value.phase &&
        prev?.mine === value.mine &&
        prev?.reclaimable === value.reclaimable
          ? prev
          : { ...value, draftToken: prev?.draftToken },
      )
      if (!passive) setError('')
    } catch {
      if (!signal?.aborted) setError('Conversation unavailable. Reload to try again.')
    }
  }
  useEffect(() => {
    const ac = new AbortController()
    if (visible) void load(ac.signal)
    return () => ac.abort()
  }, [c.id, visible])
  useEffect(() => {
    if (chat?.events.length) bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [chat])
  const phase = chat?.phase ?? c.phase
  const locale = chat?.locale ?? c.language ?? 'en'
  const words = controls[locale] ?? controls.en
  const kind = chat?.proposal.kind
  const address =
    kind === 'address' ||
    (!kind && c.reason === 'ADDRESS_ISSUE' && !chat?.proposal.date && !chat?.proposal.slot)
  const mutedAddress = kind === 'address' && phase === 'confirming' && !chat?.preview
  useEffect(() => {
    if (!chat || sending || !visible) return
    const ac = new AbortController()
    const refresh = () => {
      if (!document.hidden) void load(ac.signal, true)
    }
    const timer = window.setInterval(refresh, 3500)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      ac.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [chat, sending, c.id, visible])
  async function act(action: string) {
    if (!chat || sending) return
    request.current++
    setSending(true)
    setError('')
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operator, action, id: c.id, version: chat.version }),
      })
      const value = await res.json()
      if (!res.ok) {
        await load(undefined, true)
        setError(value.error ?? 'Case unavailable')
        return
      }
      setChat({ ...value, draftToken: chat.draftToken })
      update(c.id, value.phase)
    } catch {
      setError('Action uncertain. Reload before retrying.')
    } finally {
      setSending(false)
    }
  }
  const stopped = phase === 'stopped'
  const confirming = phase === 'confirming'
  const final = ['scheduled', 'updated', 'returned', 'prepaid', 'review', 'closed'].includes(phase)
  async function send(text: string) {
    if (!chat || !text.trim() || sending || stopped) return
    request.current++
    setSending(true)
    setError('')
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: c.id,
          text,
          version: chat.version,
          draftToken: chat.draftToken,
        }),
      })
      if (!r.ok) {
        await load()
        setDraft('')
        setError(
          r.status === 409
            ? 'This chat changed. Review the latest message.'
            : 'Result uncertain. Check the timeline before retrying.',
        )
        return
      }
      const next: Chat = await r.json()
      setChat({ ...next, mine: chat.mine && next.owner === chat.owner })
      update(c.id, next.phase)
      setDraft('')
    } catch {
      setError('Connection lost. Reload to check the latest status.')
    } finally {
      setSending(false)
    }
  }
  const options = chat?.available ?? []
  return (
    <section
      className={'detail ' + (details ? 'show-info' : '')}
      aria-label="Selected conversation"
    >
      <div className="chat">
        <div className="chathead">
          <button className="back" onClick={back} aria-label="Back to inbox">
            <ArrowLeft size={19} />
          </button>
          <Brand brand={c.brand} />
          <div className="chathead-meta">
            <div className="chathead-top">
              <h2>Customer chat</h2>
              <span className="attempt-chip">Attempt {c.attempt_no}</span>
              <span className={'tag ' + c.reason}>{reasonName(c.reason)}</span>
            </div>
            <span className="subtitle">
              <strong>{c.brand}</strong> <span>·</span> <span className="chat-awb">{c.awb}</span>
            </span>
          </div>
          <button
            className="info"
            aria-label="Shipment details"
            onClick={() => setDetails(!details)}
          >
            <Info size={17} />
            <span className="info-text">Details</span>
          </button>
          <label className="lang">
            <Globe2 size={15} />
            <select
              aria-label="Chat language"
              disabled={sending || !chat || final || stopped || phase === 'writing'}
              value={locale}
              onChange={(e) => void send(languages[e.target.value])}
            >
              <option value="hi">हिंदी</option>
              <option value="en">English</option>
              <option value="hinglish">Hinglish</option>
              <option value="ta">தமிழ்</option>
            </select>
          </label>
        </div>
        {chat && <Desk phase={phase} chat={chat} act={act} busy={sending} />}
        <div className="messages" aria-live="polite">
          <div className="day">TMS sandbox · {labels[phase]}</div>
          {chat && !stopped && c.opening && (
            <div className="bubble" data-actor="agent">
              <strong>
                Dellivery <BadgeCheck size={14} className="verified-badge" color="white" />
              </strong>
              <p lang={c.language || 'en'}>{c.opening}</p>
            </div>
          )}
          {chat?.events
            .filter((e) => ['inbound', 'reply', 'reminder'].includes(e.kind))
            .map((e) => (
              <div
                key={e.seq}
                data-actor={e.actor}
                className={'bubble ' + (e.actor === 'customer' ? 'outgoing' : '')}
              >
                <strong>
                  {e.actor === 'customer' ? (
                    'Customer'
                  ) : e.actor === 'operator' ? (
                    <>
                      <Headset size={13} />
                      Delivery desk
                    </>
                  ) : (
                    <>
                      Dellivery <BadgeCheck size={14} className="verified-badge" color="white" />
                    </>
                  )}
                </strong>
                <p
                  lang={
                    e.actor === 'customer'
                      ? /[\u0900-\u097f]/.test(e.detail)
                        ? 'hi'
                        : /[\u0b80-\u0bff]/.test(e.detail)
                          ? 'ta'
                          : undefined
                      : locale
                  }
                >
                  {chat.preview && e.seq === chat.events.at(-1)?.seq ? chat.preview : e.detail}
                </p>
                <time>{format(e.at)}</time>
              </div>
            ))}
          {sending && (
            <div className="bubble working">
              <RefreshCw className="spin" size={14} /> Checking request…
            </div>
          )}
          {!chat && !error && <div className="day">Loading conversation…</div>}
          <div ref={bottom} />
        </div>
        <div className="compose">
          {error && (
            <div role="alert">
              {error} <button onClick={() => void load()}>Reload</button>
            </div>
          )}
          {stopped ? (
            <div className="outcome">
              <Check size={16} />
              Contact stopped
            </div>
          ) : final ? (
            <div className={'outcome ' + (phase === 'review' ? 'outcome-review' : '')}>
              <Check size={16} />
              <span>{labels[phase]}</span>
              {phase === 'review' && (
                <small className="outcome-note">Check TMS above before continuing</small>
              )}
              <button disabled={sending} onClick={() => void send('STOP')}>
                Opt out
              </button>
            </div>
          ) : (
            <>
              {chat && (
                <div className="quick">
                  {phase === 'draft' || phase === 'consented' || phase === 'handoff' ? (
                    <small>{labels[phase]} · automatic replies paused</small>
                  ) : confirming ? (
                    <>
                      <button
                        disabled={sending || mutedAddress}
                        className="primary"
                        onClick={() => void send(words[0])}
                      >
                        <Check size={15} />
                        {words[kind ? 10 : 8]}
                      </button>
                      <button disabled={sending} onClick={() => void send(words[1])}>
                        {words[kind ? 11 : 9]}
                      </button>
                    </>
                  ) : phase === 'writing' ? (
                    <button disabled={sending} onClick={() => void send('Check status')}>
                      Check status
                    </button>
                  ) : chat.proposal.date ? (
                    words.slice(5, 8).map((slot) => (
                      <button disabled={sending} key={slot} onClick={() => void send(slot)}>
                        {slot}
                      </button>
                    ))
                  ) : address && locale === 'hi' && chat.owner === 'agent' ? (
                    <button
                      disabled={sending || !!draft.trim()}
                      onClick={() => {
                        setDraft(
                          kind === 'address'
                            ? 'सही पिनकोड 110016 है'
                            : 'मकान 42, नमूना गली, लैंडमार्क टेस्ट स्कूल, शहर दिल्ली, पिनकोड 999999',
                        )
                        composer.current?.focus()
                      }}
                    >
                      {kind === 'address'
                        ? 'Use sample PIN · 110016'
                        : 'Use sample address · 999999'}
                    </button>
                  ) : address ? (
                    <button disabled={sending} onClick={() => void send(words[4])}>
                      {words[4]}
                    </button>
                  ) : (
                    <>
                      {c.reason === 'COD_NOT_READY' && (
                        <button disabled={sending} onClick={() => void send(words[2])}>
                          {words[2]}
                        </button>
                      )}
                      {c.reason === 'CUSTOMER_REFUSED' && (
                        <button disabled={sending} onClick={() => void send(words[3])}>
                          {words[3]}
                        </button>
                      )}
                      {options.map((d) => (
                        <button key={d} disabled={sending} onClick={() => void send(d)}>
                          {new Date(d).toLocaleDateString(
                            locale === 'hi' ? 'hi-IN' : locale === 'ta' ? 'ta-IN' : 'en-IN',
                            {
                              timeZone: 'Asia/Kolkata',
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                            },
                          )}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
              <div className="hint">
                {mutedAddress
                  ? 'Address hidden after reload. Re-enter it to review before confirming.'
                  : locale === 'hi'
                    ? 'केवल काल्पनिक जानकारी दें। संदेश रोकने के लिए STOP भेजें।'
                    : 'Sandbox · Use fictional details. Send STOP to opt out.'}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void send(draft)
                }}
              >
                <input
                  disabled={!chat || sending}
                  value={draft}
                  maxLength={500}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label="Customer reply"
                  ref={composer}
                  placeholder={
                    locale === 'hi'
                      ? 'अपना जवाब लिखें…'
                      : address
                        ? 'House, street, landmark, city, pincode…'
                        : 'Type a customer reply…'
                  }
                />
                <button disabled={!chat || !draft.trim() || sending} aria-label="Send reply">
                  <SendHorizontal size={18} />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
      <div className="drawer-scrim" onClick={() => setDetails(false)} aria-hidden="true" />
      <aside className="details" aria-label="Shipment details">
        <div className="shipment-title">
          <h2>Shipment details</h2>
          <button aria-label="Close details" className="info" onClick={() => setDetails(false)}>
            <X size={19} />
          </button>
        </div>
        <div className="brand">
          <Brand brand={c.brand} />
          <div>
            <strong>{c.brand}</strong>
            <div className="subtitle">Cash on delivery</div>
          </div>
        </div>
        <dl className="telemetry-grid">
          <div className="telemetry-awb">
            <dt>Air waybill</dt>
            <dd className="copy">
              {c.awb}
              <button
                title={copied ? 'Copied' : 'Copy AWB'}
                aria-label="Copy AWB"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(c.awb)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1800)
                  } catch {
                    setCopied(false)
                  }
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </button>
            </dd>
          </div>
          <div>
            <dt>Failure reason</dt>
            <dd>
              <span className={'tag ' + c.reason}>{reasonName(c.reason)}</span>
            </dd>
          </div>
          <div>
            <dt>Preferred language</dt>
            <dd>{langName(c)}</dd>
          </div>
        </dl>
        <div
          className="statuscard"
          data-state={
            phase === 'review' || phase === 'writing'
              ? 'alert'
              : chat?.mine
                ? 'owned'
                : chat?.owner !== 'agent'
                  ? 'manual'
                  : 'agent'
          }
        >
          <strong>{labels[phase]}</strong>
          <small>
            {chat?.owner === 'desk'
              ? 'Desk queue'
              : chat?.owner === 'agent'
                ? 'Agent'
                : chat?.owner}{' '}
            · {ageOf(c)}
          </small>
          <small>
            {chat?.proposal.date
              ? [chat.proposal.date, chat.proposal.slot, 'IST'].join(' ')
              : kind === 'address'
                ? 'Address protected'
                : kind || 'No proposed change'}
          </small>
          <small>
            {phase === 'review'
              ? 'Reconcile before retrying'
              : phase === 'writing'
                ? 'TMS write in progress'
                : phase === 'draft'
                  ? 'Review and send proposal'
                  : phase === 'consented'
                    ? 'Operator approval needed'
                    : phase === 'confirming'
                      ? 'Awaiting customer consent'
                      : phase === 'handoff'
                        ? 'Take over this case'
                        : final || stopped
                          ? 'No further action'
                          : 'Waiting for a reply'}
          </small>
        </div>
        <div className="activity">
          <h3>Delivery activity</h3>
          {chat?.related.map((attempt, i) => (
            <details className="related-attempt" key={attempt.attempted_at + '-' + i}>
              <summary>
                Same shipment · Attempt {attempt.attempt_no} · {format(attempt.attempted_at, true)}
              </summary>
              <p>
                {reasonName(attempt.reason)} · {labels[attempt.phase] ?? attempt.phase} · TMS{' '}
                {attempt.status}
              </p>
              {attempt.events.map((e) => (
                <div key={e.seq}>
                  <strong>
                    {e.kind.replaceAll('_', ' ')} · {e.actor}
                  </strong>
                  <p>{e.detail}</p>
                  <time>{format(e.at, true)} IST</time>
                </div>
              ))}
              <p>Imported {format(attempt.imported_at, true)} IST</p>
            </details>
          ))}
          {chat?.events
            .slice()
            .reverse()
            .map((e) => (
              <div
                key={e.seq}
                data-actor={e.actor}
                data-kind={e.kind}
                className={'event ' + e.kind}
                title={'Reference ' + e.ref}
              >
                {e.kind === 'verified' ? <Check size={15} /> : <Clock3 size={15} />}
                <div className="event-card">
                  <div className="event-head">
                    <strong>{e.kind.replaceAll('_', ' ')}</strong>
                    <span className="event-actor">{e.actor}</span>
                  </div>
                  <small>{e.detail}</small>
                  <small className="stamp">{format(e.at, true)}</small>
                </div>
              </div>
            ))}
          <div className="event" data-actor="agent" data-kind="opener">
            <MessageCircle size={15} />
            <div className="event-card">
              <div className="event-head">
                <strong>Opener prepared</strong>
                <span className="event-actor">Agent</span>
              </div>
              {chat && <small className="stamp">{format(chat.preparedAt, true)} IST</small>}
            </div>
          </div>
          <div className="event" data-actor="system" data-kind="import">
            <Box size={15} />
            <div className="event-card">
              <div className="event-head">
                <strong>Report imported</strong>
                <span className="event-actor">TMS sandbox</span>
              </div>
              {chat && <small className="stamp">{format(chat.importedAt, true)} IST</small>}
            </div>
          </div>
          <div className="event" data-actor="courier" data-kind="attempt">
            <CircleAlert size={15} />
            <div className="event-card">
              <div className="event-head">
                <strong>Attempt {c.attempt_no} failed</strong>
                <span className="event-actor">Courier</span>
              </div>
              <small className="stamp">{format(c.attempted_at, true)} IST</small>
            </div>
          </div>
        </div>
      </aside>
    </section>
  )
}

function App() {
  const [data, setData] = useState<Inbox>()
  const [selected, setSelected] = useState(location.hash.slice(1))
  const [mobile, setMobile] = useState(!!location.hash)
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const layout = matchMedia('(max-width: 760px)')
    const resize = () => setNarrow(layout.matches)
    layout.addEventListener('change', resize)
    return () => layout.removeEventListener('change', resize)
  }, [])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const revision = useRef('')
  const fetching = useRef(false)
  async function refresh(passive = false) {
    if (fetching.current) return
    fetching.current = true
    if (!passive) setBusy(true)
    try {
      const res = await fetch(
        '/api/inbox' + (passive ? '?rev=' + encodeURIComponent(revision.current) : ''),
        { signal: AbortSignal.timeout(20000) },
      )
      if (!res.ok) throw Error()
      if (res.status !== 204) {
        const result: Inbox = await res.json()
        revision.current = result.revision
        // Pin the initial chat. A live queue re-sort must never move a draft
        // to a different shipment or silently open the next report.
        if (!data && !location.hash) {
          const fresh =
            result.items.find(
              (item) =>
                item.phase === 'collecting' &&
                item.owner === 'agent' &&
                !item.contacted &&
                item.reason === 'FUTURE_DELIVERY_REQUESTED' &&
                item.language === 'en',
            ) ??
            result.items.find(
              (item) => item.phase === 'collecting' && item.owner === 'agent' && !item.contacted,
            ) ??
            result.items.find((item) => item.phase === 'collecting' && item.owner === 'agent')
          if (fresh) setSelected((prev) => prev || fresh.id)
        }
        setData(result)
      }
      setError(false)
    } catch {
      setError(true)
    } finally {
      fetching.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    void refresh()
    const tick = () => {
      if (!document.hidden) void refresh(true)
    }
    const timer = setInterval(tick, 5000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  const current = selected ? data?.items.find((c) => c.id === selected) : data?.items[0]
  function choose(c: Conversation) {
    setSelected(c.id)
    setMobile(true)
    history.replaceState(null, '', '#' + c.id)
  }
  return (
    <>
      <header>
        <img src="/mark.svg" width="36" height="36" alt="" />
        <strong className="logo">Dellivery</strong>
        <span className="product">NDR Rescue</span>
        <div className="right">
          {data && <Cases items={data.items} choose={choose} />}
          <span className="sync">
            {data?.lastSync && (
              <>
                <Clock3 size={14} />
                Synced {format(data.lastSync, true)} IST
              </>
            )}
          </span>
          <span className="environment">
            <i />
            TMS sandbox
          </span>
          <button
            title="Reload saved inbox"
            aria-label="Refresh inbox"
            disabled={busy}
            onClick={() => void refresh()}
            className="square"
          >
            <RefreshCw size={16} className={busy ? 'spin' : ''} />
          </button>
        </div>
      </header>
      {data && (
        <div className={mobile && current ? 'metrics-host hide-small' : 'metrics-host'}>
          <Report reports={data.reports} />
        </div>
      )}
      {error && (
        <div role="alert">
          The inbox could not refresh. <button onClick={() => void refresh()}>Try again</button>
        </div>
      )}
      {data ? (
        <main className={mobile && current ? 'view-chat' : ''}>
          <Queue all={data.items} selected={current?.id} choose={choose} />
          {current ? (
            <Detail
              key={current.id}
              c={current}
              visible={mobile || !narrow}
              update={(id, phase) => {
                void refresh(true)
                setData(
                  (d) =>
                    d && {
                      ...d,
                      items: d.items.map((item) => (item.id === id ? { ...item, phase } : item)),
                    },
                )
              }}
              back={() => {
                setMobile(false)
                history.replaceState(null, '', location.pathname)
              }}
            />
          ) : (
            <div className="empty">
              <Package size={38} />
              <strong>
                {selected
                  ? 'This report is no longer open. Choose another shipment.'
                  : 'Waiting for the first import'}
              </strong>
            </div>
          )}
        </main>
      ) : busy ? (
        <div className="loading">
          <RefreshCw size={21} className="spin" />
          Loading delivery reports…
        </div>
      ) : null}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
