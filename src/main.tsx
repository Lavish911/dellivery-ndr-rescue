import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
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
import './styles.css'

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
  const [filters, setFilters] = useState(false)
  const [page, setPage] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const filtered = useMemo(
    () =>
      all.filter(
        (c) =>
          (!reason || c.reason === reason) &&
          (!language || langName(c) === language) &&
          (c.awb + ' ' + c.brand).toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [all, q, reason, language],
  )
  const pages = Math.max(1, Math.ceil(filtered.length / limit))
  const number = Math.min(page, pages - 1)
  const isFiltered = !!(language || reason)
  function reset() {
    setQ('')
    setReason('')
    setLanguage('')
    setPage(0)
  }
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [number, reason, language, q])
  return (
    <aside className="queue" aria-label="Open reports">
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
          </div>
        )}
        <div className="sort">
          <span>Open reports</span>
          {isFiltered ? <button onClick={reset}>Reset filters</button> : <span>Newest first</span>}
        </div>
      </div>
      <div className="reports" ref={list}>
        {filtered.slice(number * limit, (number + 1) * limit).map((c) => (
          <button
            key={c.id}
            aria-current={c.id === selected}
            className="report"
            onClick={() => choose(c)}
          >
            <Brand brand={c.brand} />
            <span className="summary">
              <span className="row">
                <strong>{c.brand}</strong>
                <time>{format(c.attempted_at, true).split(',')[0]}</time>
              </span>
              <span className="awb">{c.awb}</span>
              <span className={'tag ' + c.reason}>{reasonName(c.reason)}</span>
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

function Detail({ c, back }: { c: Conversation; back: () => void }) {
  const [details, setDetails] = useState(false)
  const [copied, setCopied] = useState(false)
  const [draft, setDraft] = useState('')
  const [turns, setTurns] = useState<string[]>([])
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (turns.length) bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [turns])
  const stopped = turns.some((t) => /^stop$/i.test(t))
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
          <div className="chat-icon">
            <MessageCircle size={21} />
          </div>
          <div>
            <h2>Customer chat</h2>
            <span className="subtitle">
              {c.brand} <span>·</span> {c.awb}
            </span>
          </div>
          <button
            className="info"
            aria-label="Shipment details"
            onClick={() => setDetails(!details)}
          >
            <Info size={19} />
          </button>
          <span className="lang">
            <Globe2 size={15} />
            {langName(c)}
          </span>
        </div>
        <div className="messages" aria-live="polite">
          <div className="day">Conversation preview</div>
          <div className="bubble">
            <strong>
              Dellivery <BadgeCheck size={15} fill="#197963" color="white" />
            </strong>
            <p lang={c.language || 'en'}>{c.opening}</p>
          </div>
          {turns.map((t, i) => (
            <div className="bubble outgoing" key={i}>
              <p>{t}</p>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <div className="compose">
          <div className="hint">
            {stopped
              ? 'Preview stopped. No messages will be sent.'
              : 'Preview only. Replies stay in this tab and clear when you switch shipments.'}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim() && !stopped) {
                setTurns([...turns, draft.trim()])
                setDraft('')
              }
            }}
          >
            <input
              disabled={stopped}
              value={draft}
              maxLength={500}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Customer reply"
              placeholder="Type a customer reply…"
            />
            <button disabled={!draft.trim() || stopped} aria-label="Preview reply">
              <SendHorizontal size={18} />
            </button>
          </form>
        </div>
      </div>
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
        <dl>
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
          <dt>Failure reason</dt>
          <dd>
            <span className={'tag ' + c.reason}>{reasonName(c.reason)}</span>
          </dd>
          <dt>Preferred language</dt>
          <dd>{langName(c)}</dd>
        </dl>
        <div className="activity">
          <h3>Delivery activity</h3>
          <div className="event">
            <CircleAlert size={16} />
            <strong>Attempt {c.attempt_no} failed</strong>
            <small>{format(c.attempted_at, true)} IST</small>
          </div>
          <div className="event">
            <Box size={16} />
            <strong>Report imported</strong>
            <small>From TMS sandbox</small>
          </div>
          <div className="event">
            <MessageCircle size={16} />
            <strong>Opener prepared</strong>
            <small>Awaiting customer preview</small>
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
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  async function refresh() {
    setBusy(true)
    try {
      const res = await fetch('/api/inbox', { signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw Error()
      setData(await res.json())
      setError(false)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void refresh()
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
            onClick={refresh}
            className="square"
          >
            <RefreshCw size={16} className={busy ? 'spin' : ''} />
          </button>
        </div>
      </header>
      {error && (
        <div role="alert">
          The inbox could not refresh. <button onClick={refresh}>Try again</button>
        </div>
      )}
      {data ? (
        <main className={mobile && current ? 'view-chat' : ''}>
          <Queue all={data.items} selected={current?.id} choose={choose} />
          {current ? (
            <Detail
              key={current.id}
              c={current}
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
