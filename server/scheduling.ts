import { asksForAnotherAttempt } from './intent.ts'
export type Locale = 'en' | 'hinglish' | 'hi' | 'ta'
export type Slot = 'morning' | 'afternoon' | 'evening'
export type Action = 'reattempt' | 'address' | 'payment-mode' | 'rto'
export type Proposal = { date?: string; slot?: Slot; kind?: Action; sealed?: string }
export type Booking = { date: string; slot: Slot }
export const complete = (p: Proposal): p is Booking => !!p.date && !!p.slot

// Date arithmetic uses IST calendar dates, never the server's local timezone.
export function dateInIndia(now = new Date(), offset = 0) {
  return new Date(now.getTime() + 330 * 60000 + offset * 86400000).toISOString().slice(0, 10)
}
export function choices(now = new Date()) {
  return [0, 1, 2, 3]
    .map((n) => dateInIndia(now, n))
    .filter((d) => new Date(d + 'T00:00:00Z').getUTCDay() !== 0)
}
export function valid(p: Proposal, now = new Date()): p is Booking {
  return (
    complete(p) &&
    choices(now).includes(p.date) &&
    ['morning', 'afternoon', 'evening'].includes(p.slot)
  )
}
export function language(text: string, previous?: string | null): Locale {
  if (/[\u0b80-\u0bff]/u.test(text)) return 'ta'
  if (/[\u0900-\u097f]/u.test(text)) return 'hi'
  if (
    /\b(kal|parso[n]?|aaj|subah|shaam|sham|dopahar|dop[e]?har|haan|han|nahi|hai|bhejo|theek|sahi|karo|chahiye|bhejna)\b/i.test(
      text,
    )
  )
    return 'hinglish'
  if (
    /\b(yes|no|please|tomorrow|today|morning|evening|afternoon|delivery|correct|confirm|cancel|english)\b/i.test(
      text,
    )
  )
    return 'en'
  return previous === 'hi' || previous === 'ta' || previous === 'hinglish' ? previous : 'en'
}

export const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[!.,?।]+$/u, '')
    .trim()
export function isStop(text: string) {
  // Honour a standalone command inside a sentence, but not "near the bus stop"
  // or "stop wasting my time". Never use STOP as a return instruction.
  const command = normalize(text)
  if (
    /(?:^|[.,;:!?।]\s*|^(?:no(?: thanks)?|thanks|please)\s+)(?:please\s+)?stop(?:\s+please)?(?:$|[.,;:!?।])/u.test(
      command,
    )
  )
    return true
  if (
    /\bstop (?:all |the |these |your |any |further |sending (?:me )?)(?:messages?|texts?|sms|calls?|updates?|notifications?|contact)\b/u.test(
      command,
    )
  )
    return true
  if (
    /^(?:please\s+)?stop(?:\s*[,;:।!?]\s*|\s+(?:all|further)\s+(?:calls|messages|contact)\b)|^(?:please\s+)?(?:don't|don’t|do not)\s+(?:text|call|message|contact)\s+me\b/u.test(
      normalize(text),
    )
  )
    return true
  const t = command.replace(/[,،]+/gu, ' ').replace(/\s+/g, ' ').trim()
  if (/(?:^|[.!?।]\s*)stop[.!?।](?:\s|$)/u.test(t)) return true
  return /^(?:please )?s[\s.]*t[\s.]*o[\s.]*p(?: please| now)?$|(?:^|\s)(?:stop(?:\s+(?:sending|messaging|texting|contacting|calling|messages|sms|bhejna))|unsubscribe|opt[ -]?out|do not contact|don't message|bhejna band karo|message mat (?:karo|bhejo))\b|(?:मैसेज|संदेश|संपर्क).*(?:बंद|मत|नहीं)|^(?:बंद करो|रोकें)$|(?:செய்தி|தொடர்பு).*(?:வேண்டாம்|நிறுத்த|அனுப்பாதீர்கள்)/u.test(
    t,
  )
}
export const affirmative = (s: string) =>
  /^(?:yes[, ]+go ahead please|yes[, ]+please (?:confirm|book it)|please confirm|ok(?:ay)?[, ]+confirmed|haanji|ji haan|bilkul sahi hai|जी हाँ|जी हां|हाँ कर दीजिए|जी ठीक है|ஆம் செய்யுங்கள்|சரி உறுதி)$/u.test(
    normalize(s).replace(/[,،]/gu, '').trim(),
  ) ||
  /^(?:yes(?:[ ,]+(?:correct|please|confirm(?:ed)?|book it|that['’]s right|that works|go ahead|do it))?|ok(?:ay)?|confirm(?:ed)?|correct|go ahead|book it|sounds good|that works|ha+a?n?(?:[ ,]+(?:sahi hai|ji|kar do|confirm|theek hai))?|sahi hai|theek hai|हाँ|हां|हाँ सही है|हां सही है|ठीक है|सही है|कर दीजिए|ஆம்|ஆம் சரி|சரி|உறுதி)$/u.test(
    normalize(s).replace(/[,،]/gu, '').trim(),
  )

const datePatterns: [number, RegExp][] = [
  [2, /\b(?:the )?day after tomorrow\b|\bparso[n]?\b|परसों?|நாளை\s*மறுநாள்|நாளைமறுநாள்/gu],
  [0, /\b(?:today|aaj)\b|आज|இன்று/gu],
  [1, /\b(?:tomorrow|tomorow|tommorow|tmrw|tmr|tmw|kal)\b|कल|நாளை/gu],
]
const slots: [Slot, RegExp][] = [
  ['morning', /\b(?:morning|mrng|mornin|subah|subha|savera|saveray)\b|सुबह|सवेरे|காலை/u],
  ['afternoon', /\b(?:afternoon|noon|dopahar|dopehar|dophar)\b|दोपहर|மதியம்|பிற்பகல்/u],
  ['evening', /\b(?:evening|evng|eve|shaa?m)\b|शाम|மாலை/u],
]
const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
export type Intent =
  'stop' | 'accept' | 'decline' | 'policy' | 'invalid' | 'change' | 'schedule' | 'unknown'
export type Parsed = { intent: Intent; candidate: Proposal; summary: string; locale: Locale }

// Only return whitelisted fields and labels. The original sentence never enters an event or prompt.
export function parse(text: string, prior?: string | null, now = new Date()): Parsed {
  const t = normalize(text)
  const locale = language(t, prior)
  function result(intent: Intent, summary: string, candidate: Proposal = {}): Parsed {
    return { intent, summary, locale, candidate }
  }
  if (isStop(t)) return result('stop', 'STOP')
  if (/\b(?:refund|discount|free delivery|cashback)\b|छूट|रिफंड|தள்ளுபடி|பணத்தைத் திரும்ப/u.test(t))
    return result('policy', 'Compensation request')
  if (affirmative(t)) return result('accept', 'Yes')
  const dates = new Set<string>()
  let rest = t.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => {
    dates.add(d)
    return ' '
  })
  for (const [n, re] of datePatterns)
    rest = rest.replace(re, () => {
      dates.add(dateInIndia(now, n))
      return ' '
    })
  for (const match of rest.matchAll(/\bin (\d{1,3}) days?\b/g))
    dates.add(dateInIndia(now, +match[1]))
  for (const [i, name] of days.entries()) {
    if (new RegExp('\\b' + name + '\\b').test(rest)) {
      const dow = new Date(dateInIndia(now)).getUTCDay()
      dates.add(dateInIndia(now, (i - dow + 7) % 7))
    }
  }
  const [date] = dates
  const windows = slots.filter(([, re]) => re.test(t)).map(([window]) => window)
  const [slot] = windows
  if (
    (date || slot) &&
    (/\b(?:tomorrow|today|morning|evening|afternoon) (?:is |will |does )?(?:not|won['’]?t|doesn['’]?t|isn['’]?t|can['’]?t)\b|\b(?:kal|parso|aaj|subah|shaa?m|dopahar) (?:ko |mein )?(?:nahi|nhi|mat)\b|(?:कल|परसों|सुबह|शाम|दोपहर)\s*(?:को |में )?(?:नहीं|मत)|(?:நாளை|காலை|மாலை|மதியம்)\s*(?:முடியாது|வேண்டாம்)/u.test(
      t,
    ) ||
      (/\b(?:not available|won['’]?t be (?:home|available)|out of town|unavailable|can['’]?t receive)\b/u.test(
        t,
      ) &&
        !/\b(?:instead|but|try|come|deliver)\b/u.test(t)))
  )
    return result('invalid', 'Rejected schedule')
  if (
    dates.size > 1 ||
    windows.length > 1 ||
    (date && !choices(now).includes(date)) ||
    /\b(?:next week|next month|yesterday|after \d+ days?|next (?:sun|mon|tues|wednes|thurs|fri|satur)day)\b|\b\d{1,2}[/.-]\d{1,2}\b|\b\d{1,2}\s*(?:am|pm)\b/iu.test(
      rest,
    )
  )
    return result('invalid', 'Invalid or ambiguous schedule')
  if (
    /\b(?:cancel|return|refuse|never ordered|don['’]?t want|do not want|not interested)\b|वापस|नहीं चाहिए|வேண்டாம்/u.test(
      t,
    )
  )
    return result('decline', 'Declined')
  if (
    /\b(?:not|don['’]?t|cannot|can['’]?t|avoid)\s+(?:deliver |come |in the )?(?:today|tomorrow|morning|afternoon|evening)\b/.test(
      t,
    )
  )
    return result('invalid', 'Rejected schedule')
  if (date || slot)
    return result('change', [date, slot].filter(Boolean).join(' · '), {
      ...(date ? { date } : {}),
      ...(slot ? { slot } : {}),
    })
  if (/^(?:no\b|nope\b|nahi\b|nahin\b|change\b|नहीं|இல்லை)/u.test(t))
    return result('decline', 'Change requested')
  if (asksForAnotherAttempt(t)) return result('schedule', 'Requested another delivery attempt')
  return result('unknown', 'Private message · content withheld')
}
