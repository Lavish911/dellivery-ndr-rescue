import { Headset, Send, ArrowRightLeft } from 'lucide-react'
export const operator = sessionStorage.getItem('desk-id') ?? crypto.randomUUID()
sessionStorage.setItem('desk-id', operator)
export type Assignment = {
  owner: string
  mine: boolean
  reclaimable: boolean
  suggestion?: string | null
}
export function Desk({
  chat,
  phase,
  act,
  busy,
}: {
  chat: Assignment
  phase: string
  act: (action: string) => void
  busy: boolean
}) {
  const mine = chat.mine
  const inFlight = phase === 'review' || phase === 'writing'
  const queue = chat.owner === 'desk'
  const claim = chat.owner === 'agent' || queue || chat.reclaimable
  const available = ['collecting', 'confirming', 'draft', 'consented', 'handoff'].includes(phase)
  if (!available && !inFlight) return null
  const stateClass = inFlight ? 'alert' : mine ? 'owned' : queue ? 'queued' : ''
  return (
    <div className={'deskbar ' + stateClass}>
      <div className="ownerline">
        <Headset size={16} />
        <strong>
          {inFlight
            ? 'Check the TMS result'
            : mine
              ? 'You have control'
              : queue
                ? 'Waiting for an operator'
                : chat.owner === 'agent'
                  ? 'Agent active'
                  : chat.owner + ' · agent paused'}
        </strong>
        {inFlight ? (
          <button disabled={busy} onClick={() => act('reconcile')}>
            Check TMS
          </button>
        ) : claim ? (
          <button className="claim" disabled={busy} onClick={() => act('claim')}>
            {chat.reclaimable ? 'Reclaim' : 'Take over'}
          </button>
        ) : mine ? (
          <button disabled={busy} onClick={() => act('release')}>
            <ArrowRightLeft size={13} />
            Release
          </button>
        ) : null}
      </div>
      {!mine && !inFlight && chat.owner !== 'agent' && (
        <small className="pause-hint">
          Automatic replies are paused.{' '}
          {chat.reclaimable
            ? 'The assignment expired. Reclaim it to respond.'
            : 'A desk operator must respond.'}{' '}
          For a live bot demo, choose Explore cases → Open Hindi chat.
        </small>
      )}
      {mine && !inFlight && (
        <>
          <small>
            {phase === 'draft'
              ? chat.suggestion
              : phase === 'consented'
                ? 'Customer confirmed. Apply the approved change to the TMS.'
                : phase === 'confirming'
                  ? 'Waiting for customer confirmation.'
                  : 'Agent paused. Choose a message or request delivery details.'}
          </small>
          <div className="opbuttons">
            {phase === 'draft' ? (
              <button disabled={busy} onClick={() => act('send')}>
                <Send size={13} />
                Send proposal
              </button>
            ) : phase === 'consented' ? (
              <button disabled={busy} onClick={() => act('apply')}>
                Apply confirmed change
              </button>
            ) : null}
            {Object.entries({
              ask: 'Ask for slot',
              address: 'Ask for address',
              payment: 'Offer prepaid',
              return: 'Offer return',
              close: 'Close chat',
            }).map(([k, v]) => (
              <button key={k} disabled={busy} onClick={() => act(k)}>
                {v}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
