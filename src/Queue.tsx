import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Compass,
  MapPinCheck,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Headset,
  PackageOpen,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { languages, reasons, type Conversation } from '../shared/reasons'
import { ageOf, Brand, count, format, labels, langName, reasonName } from './display'

const limit = 30
const emptyFilters = {
  reason: '',
  language: '',
  brand: '',
  status: '',
  age: '',
  owner: '',
  problem: '',
}
const overdue = (c: Conversation) =>
  !c.contacted && c.phase === 'collecting' && ageOf(c) !== 'Under 30 min'
const views = {
  All: () => true,
  'Needs desk': (c: Conversation) =>
    c.failed ||
    ['review', 'handoff', 'draft', 'consented'].includes(c.phase) ||
    (c.owner !== 'agent' && ['collecting', 'confirming'].includes(c.phase)),
  'Awaiting yes': (c: Conversation) => c.phase === 'confirming',
  Resolved: (c: Conversation) => ['scheduled', 'updated', 'returned', 'prepaid'].includes(c.phase),
}

type InboxProps = { items: Conversation[]; choose: (item: Conversation) => void }

export function Cases({ items, choose }: InboxProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const example = (id: string, phase: string) => items.find((c) => c.id === id && c.phase === phase)
  const examples = [
    {
      icon: MapPinCheck,
      title: 'Hindi address correction',
      detail: 'See an unserved PIN, a correction and a verified address update in Hindi.',
      item: example('26ff4798-ad65-4857-bdc6-e7b035b87e0e', 'updated'),
    },
    {
      icon: CalendarCheck,
      title: 'Recovered booking',
      detail: 'Follow the interrupted request through recovery to one verified booking.',
      item: example('2b585ad3-ef60-40be-8574-96ea462cd42c', 'scheduled'),
    },
    {
      icon: Headset,
      title: 'Operator takeover',
      detail: 'Trace the desk proposal, customer consent and operator approval.',
      item: example('ea9a80cf-c64c-414e-ad80-a4f244f1e23d', 'scheduled'),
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

export function Queue({ items: all, selected, choose }: InboxProps & { selected?: string }) {
  const [q, setQ] = useState('')
  const [options, setOptions] = useState(emptyFilters)
  const { reason, language, brand, status, age, owner, problem } = options
  const search = q.trim().toLowerCase()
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
          (c.awb + ' ' + c.brand).toLowerCase().includes(search),
      ),
    [all, search, reason, language, brand, status, age, owner, problem],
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
  const isFiltered = Object.values(options).some(Boolean)

  function filter(
    field: keyof typeof options,
    name: string,
    choices: string[] | Record<string, string>,
    placeholder = name,
  ) {
    const entries = Array.isArray(choices) ? choices.map((v) => [v, v]) : Object.entries(choices)
    return (
      <label>
        <select
          aria-label={name}
          value={options[field]}
          onChange={(e) => {
            setOptions({ ...options, [field]: e.target.value })
            setPage(0)
          }}
        >
          <option value="">{placeholder}</option>
          {entries.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <ChevronDown size={14} />
      </label>
    )
  }

  function reset() {
    setView('All')
    setOrder('priority')
    setQ('')
    setOptions(emptyFilters)
    setPage(0)
  }
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [number, options, q, view, order])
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
            {filter('reason', 'Failure reason', reasons, 'All reasons')}
            {filter(
              'language',
              'Language',
              [...Object.values(languages), 'Ask customer'],
              'All languages',
            )}
            {filter('brand', 'Brand', [...new Set(all.map((c) => c.brand))].sort())}
            {filter('status', 'Status', labels)}
            {filter('owner', 'Assignee', {
              agent: 'Agent',
              desk: 'Waiting for desk',
              staff: 'Any operator',
              ...Object.fromEntries(
                all.filter((c) => c.owner.startsWith('Desk ')).map((c) => [c.owner, c.owner]),
              ),
            })}
            {filter('age', 'Age', ['Under 30 min', '30 min – 2 h', '2 h – 24 h', 'Over 24 h'])}
            {filter('problem', 'Exceptions', { errors: 'Write issues', late: 'Overdue contact' })}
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
                <Flag c={c} />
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

function Flag({ c }: { c: Conversation }) {
  if (c.failed) return <span className="flag issue">Write issue</span>
  if (c.owner !== 'agent')
    return <span className="flag owner">{c.owner === 'desk' ? 'Desk' : c.owner}</span>
  return overdue(c) ? <span className="flag late">Overdue</span> : null
}
