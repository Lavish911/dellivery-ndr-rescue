import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choices, parse, valid, isStop, affirmative, dateInIndia } from '../server/scheduling.ts'
import { say } from '../server/replies.ts'
const friday = new Date('2026-12-25T09:00:00Z')
test('the local intent model may request details but never confirms a booking', () => {
  for (const text of [
    'Please try again',
    'can you come back later',
    'फिर से आओ',
    'மீண்டும் அனுப்புங்கள்',
  ]) {
    const result = parse(text)
    assert.equal(result.intent, 'schedule', text)
    assert.deepEqual(result.candidate, {})
  }
  for (const text of ['Where is my delivery?', 'pay online', 'unknown 9876543210'])
    assert.equal(parse(text).intent, 'unknown')
})
test('IST midnight, three-day inclusive limit and excluded Sunday', () => {
  assert.deepEqual(choices(friday), ['2026-12-25', '2026-12-26', '2026-12-28'])
  assert.equal(dateInIndia(new Date('2026-12-25T18:30:00Z')), '2026-12-26')
  for (const text of [
    'Sunday morning',
    'Day after tomorrow evening',
    '2026-12-29 morning',
    'yesterday morning',
    'tomorrow or today afternoon',
    'tomorrow morning or evening',
    'next week evening',
  ]) {
    assert.equal(parse(text, 'en', friday).intent, 'invalid', text)
  }
  assert(valid({ date: '2026-12-28', slot: 'evening' }, friday))
  assert(!valid({ date: '2026-12-29', slot: 'morning' }, friday))
})
test('multilingual proposals retain the date and slot and echo a concrete date', () => {
  const now = new Date('2026-12-21T06:00:00Z')
  for (const [text, locale, confirmation] of [
    ['Please come day after tomorrow evening', 'en', 'Yes, correct'],
    ['Parso shaam mein aa jao', 'hinglish', 'Haan sahi hai'],
    ['परसों शाम में आ जाइए।', 'hi', 'हाँ, सही है'],
    ['நாளை மறுநாள் மாலை வாருங்கள்', 'ta', 'ஆம், சரி'],
  ]) {
    const parsed = parse(text, 'en', now)
    assert.equal(parsed.locale, locale)
    assert.deepEqual(parsed.candidate, { date: '2026-12-23', slot: 'evening' })
    assert(say(parsed.locale, 'confirm', parsed.candidate).includes('2026-12-23'))
    assert(affirmative(confirmation))
  }
})
test('STOP overrides a booking and is distinct from an idiom', () => {
  for (const t of [
    's t o p',
    'STOP!',
    'STOP, please.',
    'STOP! I changed my mind about tomorrow.',
    'stop bhejna band karo',
    'Please stop messaging me',
    'unsubscribe',
    'मैसेज भेजना बंद करो',
    'செய்திகள் அனுப்பாதீர்கள்',
  ]) {
    assert.equal(isStop(t), true, t)
  }
  assert(!isStop('you idiots, stop wasting my time'))
  assert(!affirmative('yes if you give me a refund'))
  assert(!affirmative('yes, change it to tomorrow'))
  assert.equal(parse('yes if you give a discount').intent, 'policy')
})
test('private data is never copied into the normalized input', () => {
  const parsed = parse(
    'Tomorrow afternoon. My name is SensitiveName, 9876543210, 28 Example Road 560001. me@example.com',
  )
  assert.doesNotMatch(JSON.stringify(parsed), /SensitiveName|9876543210|560001|example/i)
})
