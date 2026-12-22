import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const host = new URL(process.argv[2] ?? 'http://127.0.0.1:3214')
if (
  !['http://localhost', 'http://127.0.0.1'].includes(host.protocol + '//' + host.hostname) &&
  host.origin !== 'https://dellivery-ndr-rescue-six.vercel.app'
)
  throw Error('Use the trusted demo')
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ??
    (process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
      : '/usr/bin/google-chrome'),
})
try {
  await mkdir('test-results', { recursive: true })
  const errors = []
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
    page.on('pageerror', (e) => errors.push(e.name))
    return page
  }
  const desk = await open(),
    customer = await open()
  const list = async () => {
    const r = await desk.request.get(host.origin + '/api/inbox')
    assert.equal(r.status(), 200)
    return r.json()
  }
  const before = await list()
  const item = before.items.find(
    (x) =>
      !x.contacted &&
      x.phase === 'collecting' &&
      x.reason === 'FUTURE_DELIVERY_REQUESTED' &&
      x.language === 'en',
  )
  assert(item)
  const url = host.origin + '/#' + item.id
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  await Promise.all([desk.goto(url), customer.goto(url)])
  await button(customer, 'Take over').waitFor()
  await desk.route(
    '**/api/inbox*',
    (route) => route.fulfill({ status: 503, json: { error: 'Temporary outage' } }),
    { times: 1 },
  )
  await button(desk, 'Refresh inbox').click()
  await desk.getByRole('alert').waitFor()
  await button(desk, 'Try again').click()
  await desk.getByRole('alert').waitFor({ state: 'hidden' })
  await button(desk, 'Take over').click()
  await button(desk, 'Ask for slot').waitFor()
  await customer.getByText(/Desk [A-F0-9]+ · agent paused/).waitFor()
  assert.equal(await button(customer, 'Release').count(), 0)
  await button(desk, 'Ask for slot').click()
  await customer.locator('.bubble').filter({ hasText: 'Which day and slot' }).waitFor()
  await customer.locator('.quick button').last().click()
  await button(customer, 'evening').click()
  await button(desk, 'Send proposal').waitFor()
  assert.equal(await customer.locator('.event.reply').count(), 1)
  const snapshot = async (page, name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/desk-' + name + '.png' })
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  }
  await snapshot(desk, 'owned')
  await button(desk, 'Send proposal').click()
  await button(customer, 'Confirm slot').click()
  await button(desk, 'Apply confirmed change').waitFor()
  assert.equal(await desk.locator('.event.dispatch').count(), 0)
  // Drop only the browser response. The real handler must finish before recovery.
  let lost = false
  await desk.route('**/api/chat', async (route) => {
    if (route.request().postDataJSON()?.action !== 'apply') return route.continue()
    const r = await route.fetch({ timeout: 135000 })
    if (!r.ok()) return route.fulfill({ response: r })
    lost = true
    return route.abort('failed')
  })
  await button(desk, 'Apply confirmed change').click()
  await desk.locator('.event.verified').waitFor({ timeout: 135000 })
  assert(lost)
  await customer.locator('.event.verified').waitFor()
  await desk.reload()
  await desk.locator('.event.verified').waitFor()
  const after = await list()
  assert.equal(after.metrics.resolved, before.metrics.resolved + 1)
  assert.equal(after.metrics.rescued, before.metrics.rescued + 1)
  assert.equal(after.metrics.assisted, before.metrics.assisted + 1)
  assert.equal(await desk.locator('.event.dispatch').count(), 1)
  await snapshot(desk, 'done')
  await button(desk, 'Open performance and cost report').click()
  await desk.getByLabel('Allocated infrastructure').fill('30')
  await snapshot(desk, 'metrics')
  await button(desk, 'Close report').click()
  await button(desk, 'Filter conversations').click()
  await desk.getByLabel('Status', { exact: true }).selectOption('scheduled')
  await desk.getByLabel('Assignee', { exact: true }).selectOption('staff')
  assert((await desk.locator('.reports').innerText()).includes(item.awb))
  await desk.setViewportSize({ width: 390, height: 844 })
  await button(desk, 'Back to inbox').click()
  await snapshot(desk, 'mobile')
  assert.deepEqual(errors, [])
  console.log(
    'PASS outage recovery, dropped apply response, separate desk/customer sessions, bot paused, manual proposal, consent, single dispatch, cohort counters, filters and cost report',
  )
  console.log('Public demo route', url)
} finally {
  await browser.close()
}
