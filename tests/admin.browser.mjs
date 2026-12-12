import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const origin = process.env.KPH_TEST_ORIGIN ?? 'http://localhost:5173'
const chromePath = process.env.KPH_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const screenshots = process.env.KPH_SCREENSHOTS_DIR ?? 'docs/screenshots/phase-4'
const profile = await mkdtemp(join(tmpdir(), 'kph-phase4-chrome-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--disable-gpu', '--disable-background-networking', '--hide-scrollbars', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-1500) })
chrome.on('error', (error) => { stderr += error.message })
let socket
const timeout = setTimeout(() => {
  console.error('Browser test timed out', stderr)
  socket?.close()
  chrome.kill()
  process.exit(1)
}, 210_000)

async function chromePort() {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s/)[0] }
    catch { await pause(150) }
  }
  throw new Error('Chrome debugging port unavailable. ' + stderr)
}

try {
  const port = await chromePort()
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  const waiting = new Map()
  const errors = []
  const remoteRequests = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails)
    if (message.method === 'Network.requestWillBeSent') {
      const url = message.params.request.url
      if (/^https?:/.test(url) && !url.startsWith(origin + '/')) remoteRequests.push(url)
    }
    if (!message.id) return
    const handlers = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.error) handlers.reject(new Error(JSON.stringify(message.error)))
    else handlers.resolve(message.result)
  }
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  async function expect(expression, label = expression) {
    for (let attempt = 0; attempt < 55; attempt++) {
      if (await evaluate(expression).catch(() => false)) return
      await pause(100)
    }
    const state = await evaluate('({ path: location.href, heading: document.querySelector("h1")?.textContent, focused: document.activeElement?.outerHTML.slice(0, 280), menu: document.querySelector("#store-navigation")?.className })')
    throw new Error(label + ' failed: ' + JSON.stringify(state))
  }
  async function open(path, title) {
    const outcome = await call('Page.navigate', { url: origin + path })
    assert.equal(outcome.errorText, undefined)
    await expect('document.body?.innerText.includes(' + JSON.stringify(title) + ')', path + ' renders ' + title)
  }
  const onRoute = (path) => expect('location.pathname + location.search === ' + JSON.stringify(path), 'Navigation to ' + path)
  const includes = (text) => expect('document.body.innerText.includes(' + JSON.stringify(text) + ')')
  async function click(selector) {
    const target = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await expect('!!' + target, 'Element ' + selector)
    await evaluate(target + '.click()')
  }
  async function clickText(selector, text) {
    const target = 'Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).find(el => el.textContent.includes(' + JSON.stringify(text) + '))'
    await expect('!!' + target, 'Control ' + text)
    await evaluate(target + '.click()')
  }
  async function field(selector, value) {
    await expect('!!document.querySelector(' + JSON.stringify(selector) + ')', 'Field ' + selector)
    await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    })()`)
  }
  const viewport = (width) => call('Emulation.setDeviceMetricsOverride', { width, height: width >= 1024 ? 1100 : 900, deviceScaleFactor: 1, mobile: false })
  const changeRoute = async (path) => {
    await evaluate('history.pushState(null, "", ' + JSON.stringify(path) + '); dispatchEvent(new PopStateEvent("popstate", {state: history.state}))')
    await expect('location.pathname === ' + JSON.stringify(new URL(path, origin).pathname))
    await pause(130)
  }
  async function screenshot(name) {
    await evaluate('document.fonts.ready.then(() => Promise.all([...document.images].map(image => {image.loading = "eager";return image.decode().catch(() => {})}))).then(() => scrollTo(0, 0))')
    const { cssContentSize } = await call('Page.getLayoutMetrics')
    const { data } = await call('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 },
    })
    await writeFile(join(screenshots, name + '.png'), Buffer.from(data, 'base64'))
  }


  await call('Page.enable')
  await call('Runtime.enable')
  await call('Network.enable')
  await call('Network.setBlockedURLs', { urls: ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'] })
  await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile })
  await mkdir(screenshots, { recursive: true })
  await viewport(1440)
  await open('/admin', 'Overview')
  await expect('document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes("Admin DM Sans") && f.status === "loaded") && [...document.fonts].some(f => f.family.includes("Admin Manrope") && f.status === "loaded"))', 'Both admin web fonts loaded')
  await expect('getComputedStyle(document.querySelector(".admin-sidebar")).backgroundColor === "rgb(23, 19, 30)"', 'Reference sidebar color')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement.classList.contains("skip-link") && getComputedStyle(document.activeElement).outlineStyle !== "none"', 'Keyboard skip link')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await expect('document.activeElement.id === "main-content" && location.hash === "#main-content"', 'Skip link moves keyboard focus into the workspace')
  await evaluate('document.activeElement.blur()')
  await screenshot('overview-desktop-1440')
  await field('[aria-label="Sales period"]', 'Last 30 days')
  await field('[aria-label="Overview branch"]', 'Silay')
  await expect('document.querySelectorAll(".chart-column").length === 30 && document.querySelectorAll(".inventory .stock-row").length === 1', 'Period and branch update overview widgets')
  await click('nav a[href="/admin/orders"]')
  await onRoute('/admin/orders')
  await screenshot('orders-desktop-1440')
  await field('[aria-label="Search orders"]', 'Mica')
  await expect('Array.from(document.querySelectorAll("table[aria-label=Orders] tbody tr")).every(el => el.textContent.includes("Mica")) && document.querySelectorAll("table[aria-label=Orders] tbody tr").length === 2', 'Order search')
  await click('[aria-label="Open order KPH-DEMO-0010"]')
  await includes('Order KPH-DEMO-0010')
  await expect('document.querySelector("[aria-label=\'Order details\']").textContent.includes("GCash")', 'Order detail separates payment and fulfillment')
  await field('[aria-label="Fulfillment status"]', 'Shipped')
  await clickText('[aria-label="Order details"] button', 'Update status')
  await includes('Sample statuses updated')
  await expect('document.querySelector("[aria-label=\'Order details\'] .order-meta").textContent.includes("Paid") && document.querySelector("[aria-label=\'Order details\'] .order-meta").textContent.includes("Shipped")')
  await clickText('[aria-label="Order details"] button', 'Cancel order')
  await expect('document.querySelector("dialog").open', 'Order cancel confirmation')
  await clickText('dialog button', 'Confirm')
  await includes('Sample order cancelled')
  await field('[aria-label="Search orders"]', '')
  await clickText('.workspace-tools button', '+ New order')
  await field('form[aria-label="New sample order"] select[name=customer]', 'alex')
  await field('form[aria-label="New sample order"] label:has(option[value="daydream"]) select', 'daydream')
  await clickText('form[aria-label="New sample order"] button', 'Add item')
  await clickText('form[aria-label="New sample order"] button', 'Save order')
  await includes('saved.')
  await expect('document.querySelector("table[aria-label=Orders] tbody tr").textContent.includes("Alex Demo Reyes")', 'Manual sample order appears')

  await click('nav a[href="/admin/products"]')
  await onRoute('/admin/products')
  await screenshot('products-desktop-1440')
  await field('[aria-label="Search products"]', 'daydream')
  await expect('document.querySelectorAll("table[aria-label=Products] tbody tr").length === 1', 'Product search filters')
  await field('[aria-label="Search products"]', '')
  await clickText('.workspace-tools button', '+ Add product')
  await field('input[name=name]', 'Demo Purple Card')
  await field('input[name=artist]', 'ENHYPEN')
  await field('input[name=supplier]', 'Demo Supplier')
  await field('input[name=price]', '25.5')
  await field('input[name=Silay]', '3')
  await clickText('form[aria-label="Add product"] button', 'Save product')
  await includes('Sample product saved')
  await click('[aria-label="Edit Demo Purple Card"]')
  await field('dialog input[name=name]', 'Demo Lavender Card')
  await clickText('dialog button', 'Save product')
  await expect('!!document.querySelector("[aria-label=\'Edit Demo Lavender Card\']")', 'Product edit saved with a stable record')
  await click('[aria-label="Remove Demo Lavender Card"]')
  await clickText('dialog button', 'Confirm')
  await includes('Sample product removed')

  await click('nav a[href="/admin/inventory"]')
  await onRoute('/admin/inventory')
  await screenshot('inventory-desktop-1440')
  await field('.branch-filter select', 'Talisay')
  await expect('!!document.querySelector("table[aria-label=\'Talisay inventory\']")', 'Branch inventory switch')
  await field('[aria-label="Search products"]', 'Army Bomb')
  await expect('document.querySelector("[aria-label^=\'Decrease stock for Army\']").disabled', 'Cannot decrement zero stock')
  await click('[aria-label^="Increase stock for Army"]')
  await expect('document.querySelector("[aria-label=\'Selected variant quantity\']").textContent === "1"', 'Variant stock increments locally')
  await click('[aria-label^="Decrease stock for Army"]')
  await expect('document.querySelector("[aria-label=\'Selected variant quantity\']").textContent === "0"')

  await click('nav a[href="/admin/customers"]')
  await onRoute('/admin/customers')
  await screenshot('customers-desktop-1440')
  await field('[aria-label="Search customers"]', 'alex')
  await expect('document.querySelectorAll("table[aria-label=Customers] tbody tr").length === 1', 'Customer search filters')
  await click('[aria-label="View Alex Demo Reyes"]')
  await expect('document.querySelector("[aria-label=\'Customer details\']").textContent.includes("alex@example.com")')
  await clickText('.workspace-tools button', '+ Add customer')
  await field('input[name=name]', 'Demo Review Fan')
  await field('input[name=email]', 'review@example.com')
  await clickText('form[aria-label="Add sample customer"] button', 'Save customer')
  await includes('Sample customer added')

  await click('nav a[href="/admin/vouchers"]')
  await onRoute('/admin/vouchers')
  await screenshot('vouchers-desktop-1440')
  await clickText('.segmented button', 'Inactive')
  await expect('!document.querySelector("table[aria-label=Vouchers]").textContent.includes("HAVEN10")')
  await clickText('.segmented button', 'All')
  await clickText('.workspace-tools button', '+ Add voucher')
  await field('dialog input[name=code]', 'DEMO42')
  await field('dialog select', 'Free shipping')
  await clickText('dialog button', 'Save voucher')
  await includes('DEMO42')
  await click('[aria-label="Edit DEMO42"]')
  await field('dialog select[name=status]', 'Active')
  await clickText('dialog button', 'Save voucher')
  await includes('Sample voucher saved')

  const reports = [
    ['/admin/reports/sales', 'Sales report', 'sales-report'],
    ['/admin/reports/best-sellers', 'Best sellers', 'best-sellers'],
    ['/admin/reports/inventory', 'Inventory report', 'inventory-report'],
    ['/admin/reports/customers', 'Customer report', 'customer-report'],
  ]
  for (const [path, heading, name] of reports) {
    await click('nav a[href="' + path + '"]')
    await onRoute(path)
    await includes(heading)
    await screenshot(name + '-desktop-1440')
  }
  await click('nav a[href="/admin/reports/sales"]')
  await field('[aria-label="Report filters"] select', 'Bacolod')
  await expect('Array.from(document.querySelectorAll("table[aria-label=\'Sales list\'] tbody tr")).every(row => row.textContent.includes("Bacolod"))', 'Report branch filter')
  await field('[aria-label="Report filters"] input[type=date]', '2099-01-01')
  await includes('No data for this selection.')
  await clickText('[aria-label="Report filters"] button', 'Clear filters')
  const salesDownload = '.orders-panel:has(table[aria-label="Sales by branch"]) button:enabled'
  await expect('!!document.querySelector(' + JSON.stringify(salesDownload) + ')', 'Sales rows return after clearing filters')
  await click(salesDownload)
  let csv
  for (let attempt = 0; attempt < 100 && !csv; attempt++) {
    try { csv = await readFile(join(profile, 'demo-sales-by-branch.csv'), 'utf8') }
    catch { await pause(100) }
  }
  assert.ok(csv?.includes('"Demonstration data"') && csv.includes('"Dataset"'), 'Browser downloaded the labeled demo CSV')
  await field('[aria-label="Preview role"]', 'staff')
  await includes('This page is available in the administrator preview.')
  await expect('document.querySelectorAll("nav[aria-label=Administration] a").length === 5 && !document.querySelector("nav a[href=\'/admin/vouchers\']")', 'Staff navigation')
  await click('nav a[href="/admin"]')
  await includes('Orders needing action')
  await screenshot('staff-overview-desktop-1440')
  await click('nav a[href="/admin/products"]')
  await expect('!!document.querySelector("table[aria-label=Products]") && !document.querySelector(".workspace-tools .primary")', 'Staff product view is read only')
  await field('[aria-label="Preview role"]', 'admin')
  await evaluate('history.back()')
  await onRoute('/admin')
  await evaluate('history.forward()')
  await onRoute('/admin/products')
  await call('Page.reload')
  await expect('document.querySelector("h1").textContent === "Products"', 'Refresh at a direct administrative page')
  await open('/admin/login', 'Admin login')
  await expect('document.querySelector("[type=password]").disabled', 'Login preview collects no password')
  await screenshot('login-desktop-1440')
  await clickText('.admin-login-links a', 'Open staff preview')
  await includes('Orders needing action')
  await field('[aria-label="Preview role"]', 'admin')

  const pages = [
    ['/admin', 'Overview'], ['/admin/orders', 'Orders'], ['/admin/products', 'Products'],
    ['/admin/inventory', 'Inventory'], ['/admin/customers', 'Customers'], ['/admin/vouchers', 'Vouchers'],
    ...reports.map(([path, heading]) => [path, heading]), ['/admin/login', 'Admin login'],
  ]
  const overflowed = []
  for (const width of [360, 390, 768, 1024, 1440]) {
    await viewport(width)
    for (const [path, heading] of pages) {
      await changeRoute(path)
      await includes(heading)
      const overflow = await evaluate('document.documentElement.scrollWidth - innerWidth')
      if (overflow) {
        const elements = await evaluate('[...document.querySelectorAll("main *")].filter(el => el.getBoundingClientRect().right > innerWidth + 1 && !el.closest("table")).slice(0, 12).map(el => el.className || el.tagName)')
        overflowed.push({ width, path, overflow, elements })
      }
    }
    console.log(width + 'px: checked ' + pages.length + ' administrative routes')
  }
  assert.deepEqual(overflowed, [], 'Page overflow across administrative routes')
  await viewport(390)
  await open('/admin', 'Overview')
  await screenshot('overview-mobile-390')
  await click('[aria-label="Open admin menu"]')
  await expect('document.activeElement.closest("#admin-sidebar") !== null && document.querySelector("#admin-sidebar").classList.contains("open")', 'Menu opens and focuses the sidebar')
  await expect('Math.abs(document.querySelector("#admin-sidebar").getBoundingClientRect().left) < 1', 'Sidebar slide-in completes')
  await screenshot('navigation-mobile-390')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('document.activeElement.getAttribute("aria-expanded") === "false"', 'Escape closes the sidebar and restores focus')
  await click('[aria-label="Open admin menu"]')
  await click('nav a[href="/admin/inventory"]')
  await onRoute('/admin/inventory')
  await expect('document.querySelector("[aria-label=\'Open admin menu\']").getAttribute("aria-expanded") === "false"', 'Menu closes on navigation')
  await expect('document.querySelector(".table-wrap").scrollWidth > document.querySelector(".table-wrap").clientWidth && getComputedStyle(document.querySelector(".table-wrap")).overflowX === "auto"', 'Inventory table scrolls independently')
  await screenshot('inventory-mobile-390')
  await open('/admin/orders', 'Orders')
  await clickText('.workspace-tools button', '+ New order')
  await screenshot('order-form-mobile-390')
  await open('/admin/products', 'Products')
  await click('[aria-label^="Edit ROMANCE"]')
  await expect('document.querySelector("dialog").open && document.querySelector("dialog").getBoundingClientRect().width < innerWidth', 'Product editor fits a phone viewport')
  await screenshot('product-dialog-mobile-390')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('!document.querySelector("dialog")', 'Escape dismisses the product editor')
  await open('/admin/not-found', 'Page not found')
  await expect('localStorage.length === 0 && sessionStorage.length === 0', 'Admin changes leave browser storage empty')
  assert.deepEqual(errors, [], 'Browser runtime exceptions')
  assert.deepEqual(remoteRequests, [], 'Unexpected remote requests')
  console.log('Administrative interactions, direct links, browser history, fonts, keyboard, CSV and local-state isolation passed')
  console.log('Screenshots saved to ' + screenshots)
} finally {
  clearTimeout(timeout)
  socket?.close()
  chrome.kill()
  chrome.stderr.destroy()
}
