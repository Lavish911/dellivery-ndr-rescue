export const reasons = {
  CUSTOMER_NOT_REACHABLE: 'Customer unreachable',
  ADDRESS_ISSUE: 'Address issue',
  FUTURE_DELIVERY_REQUESTED: 'Future delivery',
  CUSTOMER_REFUSED: 'Delivery refused',
  COD_NOT_READY: 'Cash unavailable',
}

export const languages: Record<string, string> = {
  hi: 'Hindi',
  en: 'English',
  ta: 'Tamil',
  hinglish: 'Hinglish',
}

export type Conversation = {
  id: string
  awb: string
  brand: string
  reason: string
  attempt_no: number
  attempted_at: string
  language: string | null
  opening: string
  phase: string
  owner: string
  failed: boolean
  contacted: boolean
}
export type Inbox = {
  metrics: import('./metrics').Metrics
  reports: import('./metrics').Reports
  revision: string
  lastSync: string | null
  items: Conversation[]
  mode: 'live' | 'snapshot'
}
