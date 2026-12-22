import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
const url = new URL(process.argv[2] ?? 'http://127.0.0.1:3213')
if (
  !['http://localhost', 'http://127.0.0.1'].includes(url.protocol + '//' + url.hostname) &&
  url.origin !== 'https://dellivery-ndr-rescue-six.vercel.app'
)
  throw Error('Use the trusted app')
const executablePath =
  process.env.CHROME_PATH ??
  (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : '/usr/bin/google-chrome')
const browser = await chromium.launch({ executablePath, headless: true })
try {
  await mkdir('test-results', { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.name))
  const { items } = await (await page.request.get(url.origin + '/api/inbox')).json()
  const test = items.find(
    (i) => i.phase === 'collecting' && i.reason === 'ADDRESS_ISSUE' && i.language === 'hi',
  )
  assert(test)
  await page.goto(url.origin + '/#' + test.id)
  const input = page.getByLabel('Customer reply', { exact: true })
  await page.locator('.bubble p').first().waitFor()
  assert.match(await page.locator('.bubble p').first().innerText(), /[\u0900-\u097f]/)
  const send = async (text) => {
    await input.fill(text)
    await page.getByLabel('Send reply').click()
  }
  await send('मकान 42, नमूना गली, लैंडमार्क टेस्ट स्कूल, शहर दिल्ली, पिनकोड 999999')
  await page.locator('.bubble p').filter({ hasText: 'उपलब्ध नहीं' }).waitFor()
  await send('सही पिनकोड 110016 है')
  await page.getByRole('button', { name: 'पुष्टि करें', exact: true }).waitFor()
  const last = await page.locator('.bubble p').last().innerText()
  assert(last.includes('नमूना गली') && last.includes('टेस्ट स्कूल') && last.includes('110016'))
  assert(!(await page.locator('.activity').innerText()).includes('110016'))
  await page.getByRole('button', { name: 'पुष्टि करें', exact: true }).click()
  await page.locator('.event.verified').waitFor({ timeout: 140000 })
  assert.match(await page.locator('.bubble p').last().innerText(), /अपडेट/)
  await page.reload()
  await page.locator('.event.verified').waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /नमूना गली|टेस्ट स्कूल|110016|999999/)
  for (const viewport of [
    { width: 1440, height: 920 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await page.reload()
    await page.locator('.event.verified').waitFor({ state: 'attached' })
    await page.evaluate(() => document.fonts.ready)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.screenshot({ path: 'test-results/hindi-' + viewport.width + '.png' })
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS Hindi address, rejected PIN, correction, verified write, masked reload, desktop and mobile',
  )
  console.log('Public demo route', url.origin + '/#' + test.id)
} finally {
  await browser.close()
}
