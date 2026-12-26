import { languages, reasons, type Conversation } from '../shared/reasons'

export const format = (s: string, day = false) =>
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
export const count = (n: number) => n.toLocaleString('en-IN')
export const reasonName = (reason: string) =>
  reasons[reason as keyof typeof reasons] ?? 'Needs review'
export const langName = (c: Conversation) => languages[c.language ?? ''] ?? 'Ask customer'

export function Brand({ brand }: { brand: string }) {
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

export const ageOf = (c: Conversation) => {
  const t = (Date.now() - Date.parse(c.attempted_at)) / 60000
  return t < 30 ? 'Under 30 min' : t < 120 ? '30 min – 2 h' : t < 1440 ? '2 h – 24 h' : 'Over 24 h'
}
export const labels: Record<string, string> = {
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

// Only poll while the tab is visible. Refresh immediately on return.
export function pollVisible(refresh: () => void, ms: number) {
  const tick = () => {
    if (!document.hidden) refresh()
  }
  const timer = window.setInterval(tick, ms)
  document.addEventListener('visibilitychange', tick)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', tick)
  }
}
