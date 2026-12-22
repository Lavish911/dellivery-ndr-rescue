import { z } from 'zod'
import { seal, unseal } from './journal.ts'
import type { Proposal, Locale } from './scheduling.ts'
import { phrase } from './messages.ts'

const field = z
  .string()
  .trim()
  .min(2)
  .max(160)
  .regex(/^[\p{L}\p{N}\p{M}.,/'#() &–-]+$/u)
  .refine((x) => !/\d{9}|https?|www\.|refund|discount|free delivery|otp|password|upi id/i.test(x))
export const addressSchema = z.object({
  line1: field.refine((x) => /\d/.test(x) && /\p{L}/u.test(x) && x.length >= 5),
  landmark: field,
  city: field.refine((x) => !/\d/.test(x)),
  pincode: z.string().regex(/^[1-9]\d{5}$/),
})
export type Address = z.infer<typeof addressSchema>
export type Fields = Partial<Address>
export const protect = (id: string, a: Fields): Proposal => ({
  kind: 'address',
  sealed: seal(JSON.stringify(a), 'address:' + id),
})
export function unpack(id: string, p: Proposal): Fields {
  return p.sealed ? JSON.parse(unseal(p.sealed, 'address:' + id)) : {}
}
export function reveal(id: string, p: Proposal) {
  return addressSchema.parse(unpack(id, p))
}
const clean = (s: string) =>
  s
    .trim()
    .replace(/^[\s:#,.-]+|[\s,.।]+$/gu, '')
    .trim()
export function readAddress(text: string, existing: Fields = {}) {
  const data = { ...existing }
  const digits = text
    .normalize('NFKC')
    .replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 2406))
    .replace(/[௦-௯]/g, (ch) => String(ch.charCodeAt(0) - 3046))
  let line = clean(digits.replace(/[\r\n]+/g, ', ').replace(/\s+/g, ' '))
  if (/@|https?:|(?:\d[ -]?){9,}|upi id|cvv|password|\botp\b/i.test(line))
    return { data, invalid: true }
  const pins = [...line.matchAll(/(?:^|[\s,:-])(\d{5,8})(?=[\s,.।]|$)/gu)]
  if (
    !pins.length &&
    /(?:pin(?:\s*code)?|पिनकोड|பின்கோடு)\s*[:=-]?\s*\d{1,4}(?!\d)|^\d{1,4}$/iu.test(line)
  ) {
    delete data.pincode
    return { data, invalid: true }
  }
  if (pins.length > 1) {
    delete data.pincode
    return { data, invalid: true }
  }
  const pin = pins[0]?.[1]
  if (pin) {
    data.pincode = pin
    line = clean(
      line
        .replace(pin, '')
        .replace(
          /(?:pin(?:\s*code)?|postal code|पिन(?:\s*कोड)?|பின்கோடு|அஞ்சல் குறியீடு)\s*(?:is|hai|है)?\s*[:=-]?\s*(?=,|$|hai|है)/giu,
          '',
        ),
    )
  }
  const city = line.match(
    /(?:^|,\s*|\s+)(?:city|shehar|shahar|शहर|நகரம்)\s*(?:is|hai)?\s*[:=-]?\s+([^,]+)/iu,
  )
  if (city) {
    data.city = clean(city[1])
    line = clean(line.replace(city[0], ''))
  }
  line = clean(
    line
      .replace(
        /^.*?(?:[.।]\s+)(?=(?:it is |full address|address|[a-z][- ]?\d|flat|plot|house|building|unit|#|\d|मकान|घर))/iu,
        '',
      )
      .replace(
        /^.*?(?:full address|new address|correct address|my address|सही पता|புதிய முகவரி)\s*(?:is)?\s*[:=-]?\s*/iu,
        '',
      )
      .replace(/^(?:it is|address|पता|முகவரி)\s*[:=-]?\s+/iu, ''),
  )
  const prefix =
    /(?:^|[,\s]+)(?:near(?:by)?|opposite|landmark|पास में|लैंडमार्क|அடையாளம்)\s*(?:is\s*)?[:=-]?\s*([^,]+)/iu
  const suffix = /(?:^|,\s*)([^,]+?)\s+(?:ke paas|के पास|அருகில்)(?=,|$)/iu
  const mark = line.match(prefix) ?? line.match(suffix)
  if (mark) {
    data.landmark = clean(mark[1])
    line = clean(line.replace(mark[0], ''))
  }
  const parts = line.split(/\s*,\s*/u).filter(Boolean)
  const last = parts.at(-1)
  if (
    last &&
    parts.length >= 2 &&
    /^(?:New Delhi|Delhi|Mumbai|Bengaluru|Bangalore|Chennai|Pune|Kolkata|Patna|Lucknow|Hyderabad|Coimbatore|Gurugram|Noida|Jaipur|Ahmedabad|Delhi NCR|दिल्ली|मुंबई|चेन्नई|சென்னை)$/iu.test(
      last,
    )
  ) {
    data.city = last
    parts.pop()
    line = parts.join(', ')
  }
  if (/\d/u.test(line)) {
    if (
      existing.line1 &&
      /^(?:flat|house|plot|unit|मकान|घर)?\s*(?:no\.?)?\s*[\w-]*\d[\w-]*$/iu.test(line) &&
      existing.line1.includes(',')
    )
      data.line1 = line + existing.line1.slice(existing.line1.indexOf(','))
    else data.line1 = line
  } else if (!pin && !mark && !city && line.length >= 2 && existing.line1) {
    if (!existing.landmark) data.landmark = line
    else if (!existing.city) data.city = line
  }
  return { data, invalid: !!pin && !addressSchema.shape.pincode.safeParse(pin).success }
}
export function missing(a: Fields, locale: Locale) {
  const keys = Object.keys(addressSchema.shape) as (keyof Address)[]
  const fields = keys.filter((k) => !addressSchema.shape[k].safeParse(a[k]).success)
  return fields.length
    ? phrase(locale, 'missing') + ' — ' + fields.map((k) => phrase(locale, k)).join(', ')
    : null
}
export function confirmation(a: Address, locale: Locale) {
  return (
    phrase(locale, 'address') +
    '\n' +
    [a.line1, phrase(locale, 'landmark') + ' ' + a.landmark, a.city, a.pincode].join(', ')
  )
}
