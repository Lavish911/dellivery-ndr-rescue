import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BadgeCheck,
  Box,
  Check,
  CircleAlert,
  Clock3,
  Copy,
  Globe2,
  Headset,
  Info,
  MessageCircle,
  RefreshCw,
  SendHorizontal,
  X,
} from 'lucide-react'
import { languages, type Conversation } from '../shared/reasons'
import { Desk, operator, type Assignment } from './Desk'
import { ageOf, Brand, format, labels, langName, pollVisible, reasonName } from './display'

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
const controls = {
  en: {
    yes: 'Yes, correct',
    change: 'Change',
    prepaid: 'Pay online',
    returnOrder: 'Return it',
    human: 'I need a human',
    slots: ['morning', 'afternoon', 'evening'],
    confirmSlot: 'Confirm slot',
    changeSlot: 'Change slot',
    confirm: 'Confirm',
    check: 'Check details',
  },
  hinglish: {
    yes: 'Haan sahi hai',
    change: 'Nahi',
    prepaid: 'UPI link bhejo',
    returnOrder: 'Wapas bhejo',
    human: 'Agent se baat',
    slots: ['subah', 'dopahar', 'shaam'],
    confirmSlot: 'Slot confirm',
    changeSlot: 'Slot badlein',
    confirm: 'Confirm karein',
    check: 'Badlein',
  },
  hi: {
    yes: 'हाँ, सही है',
    change: 'नहीं',
    prepaid: 'ऑनलाइन भुगतान',
    returnOrder: 'वापस भेजें',
    human: 'एजेंट से बात करें',
    slots: ['सुबह', 'दोपहर', 'शाम'],
    confirmSlot: 'समय पक्का करें',
    changeSlot: 'समय बदलें',
    confirm: 'पुष्टि करें',
    check: 'बदलें',
  },
  ta: {
    yes: 'ஆம், சரி',
    change: 'இல்லை',
    prepaid: 'ஆன்லைனில் செலுத்த',
    returnOrder: 'திருப்பி அனுப்ப',
    human: 'ஊழியர் உதவி',
    slots: ['காலை', 'மதியம்', 'மாலை'],
    confirmSlot: 'நேரத்தை உறுதி செய்',
    changeSlot: 'நேரத்தை மாற்று',
    confirm: 'உறுதி செய்',
    check: 'மாற்று',
  },
}

const nextStep: Record<string, string> = {
  review: 'Reconcile before retrying',
  writing: 'TMS write in progress',
  draft: 'Review and send proposal',
  consented: 'Operator approval needed',
  confirming: 'Awaiting customer consent',
  handoff: 'Take over this case',
}
function postChat(body: object, signal?: AbortSignal) {
  return fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}

const milestones = {
  opener: { Icon: MessageCircle, actor: 'agent', label: 'Agent' },
  import: { Icon: Box, actor: 'system', label: 'TMS sandbox' },
  attempt: { Icon: CircleAlert, actor: 'courier', label: 'Courier' },
}
function milestone(kind: keyof typeof milestones, title: string, at?: string) {
  const { Icon, actor, label } = milestones[kind]
  return (
    <div className="event" data-actor={actor} data-kind={kind}>
      <Icon size={15} />
      <div className="event-card">
        <div className="event-head">
          <strong>{title}</strong>
          <span className="event-actor">{label}</span>
        </div>
        {at && <small className="stamp">{format(at, true)} IST</small>}
      </div>
    </div>
  )
}

export function Detail({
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
      const r = await postChat(
        { id: c.id, open: !passive, operator, draftToken: chat?.draftToken },
        signal,
      )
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
  const words = controls[locale as keyof typeof controls] ?? controls.en
  const kind = chat?.proposal.kind
  const address =
    kind === 'address' ||
    (!kind && c.reason === 'ADDRESS_ISSUE' && !chat?.proposal.date && !chat?.proposal.slot)
  const mutedAddress = kind === 'address' && phase === 'confirming' && !chat?.preview
  useEffect(() => {
    if (!chat || sending || !visible) return
    const ac = new AbortController()
    const stop = pollVisible(() => void load(ac.signal, true), 3500)
    return () => {
      ac.abort()
      stop()
    }
  }, [chat, sending, c.id, visible])
  async function act(action: string) {
    if (!chat || sending) return
    request.current++
    setSending(true)
    setError('')
    try {
      const res = await postChat({ operator, action, id: c.id, version: chat.version })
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
      const r = await postChat({
        id: c.id,
        text,
        version: chat.version,
        draftToken: chat.draftToken,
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
  function reply(text: string, label = text) {
    return (
      <button key={text} disabled={sending} onClick={() => void send(text)}>
        {label}
      </button>
    )
  }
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
                        onClick={() => void send(words.yes)}
                      >
                        <Check size={15} />
                        {kind ? words.confirm : words.confirmSlot}
                      </button>
                      {reply(words.change, kind ? words.check : words.changeSlot)}
                    </>
                  ) : phase === 'writing' ? (
                    reply('Check status')
                  ) : chat.proposal.date ? (
                    words.slots.map((slot) => reply(slot))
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
                    reply(words.human)
                  ) : (
                    <>
                      {c.reason === 'COD_NOT_READY' && reply(words.prepaid)}
                      {c.reason === 'CUSTOMER_REFUSED' && reply(words.returnOrder)}
                      {chat.available?.map((d) =>
                        reply(
                          d,
                          new Date(d).toLocaleDateString(
                            locale === 'hi' ? 'hi-IN' : locale === 'ta' ? 'ta-IN' : 'en-IN',
                            {
                              timeZone: 'Asia/Kolkata',
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                            },
                          ),
                        ),
                      )}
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
            {nextStep[phase] ?? (final || stopped ? 'No further action' : 'Waiting for a reply')}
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
          {milestone('opener', 'Opener prepared', chat?.preparedAt)}
          {milestone('import', 'Report imported', chat?.importedAt)}
          {milestone('attempt', 'Attempt ' + c.attempt_no + ' failed', c.attempted_at)}
        </div>
      </aside>
    </section>
  )
}
