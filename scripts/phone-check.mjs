/**
 * Opens every menu page as every kind of person, on a phone, in Safari's engine (WebKit). It needs the app running with demo data.
 *   npx playwright-core install --with-deps webkit && node scripts/phone-check.mjs
 *   CHROME=/usr/bin/google-chrome node scripts/phone-check.mjs     the same in Chrome
 */
import { chromium, devices, webkit } from 'playwright-core'

const APP = process.env.APP ?? 'http://localhost:3000'
const { CHROME } = process.env
const browser = CHROME ? await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] }) : await webkit.launch()
const faults = []
let seen = 0
for (const name of ['owner@demo.test', 'admin@demo.test', 'teacher@demo.test', 'accountant@demo.test', 'transport@demo.test', 'driver@demo.test', '80000 10001', 'YSN-ADM-0070']) {
  const context = await browser.newContext({ ...devices[CHROME ? 'Pixel 7' : 'iPhone 14'], baseURL: APP, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const page = await context.newPage()
  let at = 'login'
  const fault = (what) => faults.push(`${name}, ${at}: ${what}`)
  page.on('pageerror', (e) => fault(e.message))
  page.on('response', (r) => { if (r.status() >= 400 && !(['login', 'log out'].includes(at) && r.status() === 401)) fault(`${r.status()} ${r.url()}`) })
  try {
    await page.goto('/')
    await page.locator('form input').first().fill(name)
    await page.locator('input[type=password]').fill('Demo@1234')
    await page.getByRole('button', { name: 'Log in' }).click()
    await page.locator('header.top').waitFor()
    await context.request.post('/api/auth/tour-seen')
    const paths = await page.locator('#menu a').evaluateAll((all) => all.map((a) => a.getAttribute('href')))
    for (const path of [...paths, '/password']) {
      at = path
      await page.goto(path, { waitUntil: 'networkidle' })
      await page.locator('main h1').first().waitFor({ timeout: 10_000 })
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (wide > 1) fault(`the page is ${wide} pixels wider than the phone`)
      if (await page.getByText('Something went wrong').count()) fault('the page crashed')
      seen++
    }
    at = 'menu'
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.locator('#menu a').first().click()
    at = 'log out'
    await page.locator('button.me').click()
    await page.getByRole('button', { name: 'Log out' }).click()
    await page.getByRole('button', { name: 'Log in' }).waitFor()
  } catch (e) { fault(e.message.split('\n')[0]) }
  await context.close()
}
await browser.close()
console.log(`${seen} pages opened`)
if (faults.length || !seen) { console.error(faults.join('\n')); process.exit(1) }
