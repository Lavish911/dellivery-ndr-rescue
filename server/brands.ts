import { z } from 'zod'
import type { Action, Locale } from './scheduling.ts'

const definition = z
  .object({
    tone: z.enum(['warm', 'formal', 'neutral']),
    languages: z.array(z.enum(['en', 'hi', 'hinglish', 'ta'])).nonempty(),
    allowed: z.array(z.enum(['reattempt', 'address', 'payment-mode', 'rto'])),
  })
  .strict()

// Pilot defaults apply until a brand gives narrower instructions.
export const settings = z
  .object({
    version: z.literal(1),
    defaults: definition,
    brands: z.record(z.string(), definition.partial()),
  })
  .parse({
    version: 1,
    defaults: {
      tone: 'neutral',
      languages: ['en', 'hi', 'hinglish', 'ta'],
      allowed: ['reattempt', 'address', 'payment-mode', 'rto'],
    },
    brands: {
      Plum: { tone: 'warm' },
      boAt: { tone: 'formal' },
      Mamaearth: { tone: 'warm' },
      'Example Limited': { tone: 'formal', languages: ['en', 'hi'], allowed: ['reattempt', 'rto'] },
    },
  })
export function policy(brand: string) {
  const override = Object.hasOwn(settings.brands, brand) ? settings.brands[brand] : {}
  return { ...settings.defaults, ...override }
}
export function permitted(brand: string, language: Locale, action: Action | 'opt-out') {
  if (action === 'opt-out') return true
  const p = policy(brand)
  return p.languages.includes(language) && p.allowed.includes(action)
}
export function greeting(brand: string, language: Locale) {
  const tone = policy(brand).tone
  return {
    neutral: { hi: 'नमस्ते!', ta: 'வணக்கம்!', en: 'Hello!', hinglish: 'Namaste!' },
    warm: {
      hi: 'नमस्ते! हम आपकी मदद के लिए हैं।',
      ta: 'வணக்கம்! உதவத் தயாராக இருக்கிறோம்.',
      en: 'Hi! We’re here to help.',
      hinglish: 'Namaste! Hum madad karenge.',
    },
    formal: { hi: 'नमस्कार।', ta: 'வணக்கம்.', en: 'Hello.', hinglish: 'Namaskar.' },
  }[tone][language]
}
