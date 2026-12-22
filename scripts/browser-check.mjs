import { chromium } from 'playwright-core'
import { marked } from 'marked'
import { readFile, mkdir } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'

const host = process.argv[2] || 'http://127.0.0.1:3000'
const executablePath =
  process.env.CHROME_PATH ||
  (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : '/usr/bin/google-chrome')
if (!existsSync(executablePath)) throw Error('Set CHROME_PATH to a local Chromium executable')
const browser = await chromium.launch({ executablePath, headless: true })
await mkdir('test-results', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1410, height: 860 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.name))
  const note = marked(await readFile('docs/discovery.md', 'utf8'))
  await page.setContent(
    `<style>body{font:11pt/1.48 Arial;color:#233e38}
    h1{font-size:20pt;color:#126450}h2{font-size:14pt;break-after:avoid}
    h2:nth-of-type(3){break-before:page}
    th,td{padding:6px;border-bottom:1px solid #ccd9d3;text-align:left;vertical-align:top}
    p,li,tr{break-inside:avoid}table{border-collapse:collapse;font-size:10pt}
    th:first-child{min-width:108px}table th{background:#eaf6f1}li{margin:6px 0}</style>` + note,
  )
  const pdf = await page.pdf({
    format: 'A4',
    margin: { top: '18mm', bottom: '18mm', left: '19mm', right: '19mm' },
    path: 'test-results/discovery.pdf',
    printBackground: true,
  })
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length
  console.log('Discovery A4 pages', pages)
  assert(pages === 1 || pages === 2)
  await page.goto(host)
  const response = await page.request.get(new URL('/api/inbox', host).href)
  assert.equal(response.status(), 200)
  const { items } = await response.json()
  assert(items.length > 30)
  for (const item of items) {
    assert.deepEqual(Object.keys(item).sort(), [
      'attempt_no',
      'attempted_at',
      'awb',
      'brand',
      'contacted',
      'failed',
      'id',
      'language',
      'opening',
      'owner',
      'phase',
      'reason',
    ])
  }
  const reports = page.locator('.report')
  await reports.first().waitFor({ timeout: 30000 })
  const snapshot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/' + name + '.png' })
    assert(
      await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
      'Unexpected horizontal scroll',
    )
  }
  await snapshot('inbox')
  const target = items.find(
    (i) =>
      i.phase === 'collecting' && i.reason === 'FUTURE_DELIVERY_REQUESTED' && i.language === 'en',
  ).awb
  const search = page.getByLabel('Search by AWB or brand')
  await search.fill(target)
  assert.equal(await reports.count(), 1)
  await reports.first().click()
  assert((await page.locator('.chathead').innerText()).includes(target))
  assert((await page.locator('.copy').innerText()).includes(target))
  const firstText = await page.locator('.bubble p').first().innerText()
  assert(firstText.length > 15)
  assert.equal(firstText, items.find((x) => x.awb === target).opening)
  const dateButton = page.locator('.quick button').last()
  await dateButton.click()
  await page.getByRole('button', { name: 'afternoon', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm slot' }).waitFor()
  await snapshot('proposal')
  await page.getByRole('button', { name: 'Change slot' }).click()
  await page.getByRole('button', { name: 'Change slot' }).waitFor({ state: 'hidden' })
  await page.locator('.quick button').last().click()
  await page.getByRole('button', { name: 'evening', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm slot' }).waitFor()
  assert((await page.locator('.bubble p').last().innerText()).includes('evening'))
  const outgoingCount = await page.locator('.outgoing').count()
  await page.reload()
  await page.locator('.chathead').waitFor()
  assert((await page.locator('.chathead').innerText()).includes(target))
  await page.getByRole('button', { name: 'Confirm slot' }).waitFor()
  assert.equal(await page.locator('.outgoing').count(), outgoingCount)
  await page.getByRole('button', { name: 'Confirm slot' }).click()
  await page.locator('.outcome').waitFor({ timeout: 120000 })
  assert((await page.locator('.outcome').innerText()).includes('Re-attempt scheduled'))
  assert.equal(await page.locator('.event.verified').count(), 1)
  await snapshot('scheduled')
  await page.setViewportSize({ width: 390, height: 844 })
  await snapshot('mobile-chat')
  await page.getByLabel('Back to inbox').click()
  await snapshot('mobile-inbox')
  await page.getByLabel('Filter conversations').click()
  await page.getByLabel('Failure reason', { exact: true }).selectOption('ADDRESS_ISSUE')
  assert.equal(await reports.first().locator('.tag').innerText(), 'Address issue')
  await page.getByLabel('Next page').click()
  assert((await page.locator('.pagination').innerText()).includes('31–'))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(host + '/#missing-conversation')
  await page.reload()
  await page.getByText('This report is no longer open. Choose another shipment.').waitFor()
  assert.equal(await page.locator('.chat').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Passed desktop/mobile inbox, AWB, edit, persistence, verified booking, deep links and filtering',
  )
} finally {
  await browser.close()
}
