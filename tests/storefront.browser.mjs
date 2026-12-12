import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const origin = process.env.KPH_TEST_ORIGIN ?? 'http://localhost:5173'
const chromePath = process.env.KPH_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const screenshots = process.env.KPH_SCREENSHOTS_DIR ?? 'docs/screenshots/phase-3'
const profile = await mkdtemp(join(tmpdir(), 'kph-phase3-chrome-'))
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
  let pendingRouteChunk
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Fetch.requestPaused') pendingRouteChunk = message.params.requestId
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
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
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
  const viewport = (width) => call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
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
  await mkdir(screenshots, { recursive: true })
  await viewport(1440)
  await open('/', 'Your bias called')
  if (process.env.KPH_TEST_ROUTE_CHUNKS === '1') {
    const resources = 'performance.getEntriesByType("resource").map(entry => new URL(entry.name).pathname)'
    await expect(`${resources}.some(path => path.includes('/assets/StorefrontRoutes-') && path.endsWith('.js')) && !${resources}.some(path => path.includes('/assets/AdminRoutes-'))`,
      'A cold storefront load requests its own route assets')
    await call('Fetch.enable', { patterns: [{ urlPattern: origin + '/assets/AdminRoutes-*.js' }] })
    await call('Page.navigate', { url: origin + '/admin/login' })
    await expect('document.querySelector("[role=status]")?.textContent === "Loading page…"', 'Route loading state is announced')
    for (let attempt = 0; attempt < 50 && !pendingRouteChunk; attempt++) await pause(50)
    assert.ok(pendingRouteChunk, 'Chrome intercepted the workspace route chunk')
    await call('Fetch.failRequest', { requestId: pendingRouteChunk, errorReason: 'Failed' })
    await call('Fetch.disable')
    await includes('Page unavailable')
    await click('.route-message button')
    await includes('Welcome back')
    await expect(`${resources}.some(path => path.includes('/assets/AdminRoutes-') && path.endsWith('.js')) && !${resources}.some(path => path.includes('/assets/StorefrontRoutes-'))`,
      'Reload recovers the workspace without requesting storefront route assets')
    await open('/', 'Your bias called')
    console.log('Built route loading, asset isolation, and retry after a failed workspace chunk passed')
  }
  await expect('document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes("Storefront DM Sans") && f.status === "loaded") && [...document.fonts].some(f => f.family.includes("Storefront Syne") && f.status === "loaded"))', 'Both bundled storefront fonts load')
  await expect('document.querySelector(".hero img").naturalWidth > 0', 'Reference hero imagery loaded')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement.classList.contains("skip-link") && getComputedStyle(document.activeElement).outlineStyle !== "none"', 'Keyboard skip link and visible focus')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await expect('document.activeElement.id === "main-content" && location.hash === "#main-content"', 'Skip link moves keyboard focus into the storefront')
  await evaluate('document.activeElement.blur()')
  await screenshot('home-desktop-1440')
  await click('.cat-albums')
  await onRoute('/shop?category=albums')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 2', 'Albums filter')
  await field('select[aria-label="Artist"]', 'ENHYPEN')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 1', 'Artist filter')
  await field('input[aria-label="Search products"]', 'no-such-artist')
  await includes('No matches found')
  await clickText('.empty button', 'Clear filters')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 6', 'Clear filters')
  await field('select[aria-label="Sort products"]', 'Price: low to high')
  await expect('document.querySelector(".shop-grid .product-card").innerText.includes("Born Pink")', 'Price sort')
  await screenshot('shop-desktop-1440')
  await evaluate('history.back()')
  await onRoute('/shop')
  await evaluate('history.forward()')
  await onRoute('/shop?sort=Price%3A+low+to+high')
  await click('.product-image[href="/products/daydream"]')
  await onRoute('/products/daydream')
  await includes('ROMANCE : UNTOLD')
  await screenshot('product-desktop-1440')
  await clickText('.buy-row .btn', 'Add to bag')
  await clickText('.option-row button', 'White Midnight')
  await expect('document.querySelector(".option-row [aria-pressed=true]").innerText === "White Midnight"', 'Variant selection')
  await clickText('.buy-row .btn', 'Add to bag')
  await click('.cart-button')
  await onRoute('/cart')
  await expect('document.querySelectorAll(".cart-item").length === 2', 'Two different variants')
  await click('[aria-label="Increase Blue Noon quantity"]')
  await expect('document.querySelector(".cart-button").getAttribute("aria-label").includes("3 items")', 'Quantity change')
  await call('Page.reload')
  await expect('document.querySelectorAll(".cart-item").length === 2 && document.querySelector(".cart-button").getAttribute("aria-label").includes("3 items")', 'Cart persists after refresh')
  await click('[aria-label="Remove White Midnight from bag"]')
  await expect('document.querySelectorAll(".cart-item").length === 1', 'Variant removal')
  await field('input[aria-label="Voucher code"]', 'HAVEN10')
  await clickText('.voucher button', 'Apply')
  await includes('10% sample discount applied')
  await screenshot('bag-desktop-1440')
  await click('a[href="/checkout"]')
  await onRoute('/checkout')
  await clickText('.checkout-layout button[type=submit]', 'Continue to payment')
  await includes('Please complete all required')
  await clickText('.method-grid button', 'Store pickup')
  await field('[name=name]', 'Haven Demo Fan')
  await field('[name=phone]', '00000000000')
  await field('[name=branch]', 'Makati')
  await field('[name=date]', '2026-12-20')
  await screenshot('checkout-desktop-1440')
  await clickText('.checkout-layout button[type=submit]', 'Continue to payment')
  await onRoute('/payment')
  await clickText('.payment-methods button', 'Bank transfer')
  await clickText('.upload-box button', 'Choose demo file')
  await includes('sample-proof.pdf')
  await clickText('.simulation-actions button', 'Simulate failure')
  await includes('Payment failed')
  await clickText('.payment-methods button', 'Cash on Pickup')
  await screenshot('payment-desktop-1440')
  await clickText('.payment-layout button', 'Review order')
  await expect('document.querySelector(".review-summary").innerText.includes("Makati")', 'Checkout details carried into review')
  await clickText('.payment-layout button', 'Preview order confirmation')
  await onRoute('/order-confirmation')
  await includes('No order, payment, or email was sent.')
  await clickText('.confirmation-card button', 'Track this order')
  await onRoute('/track-order')
  await clickText('.policy-strip button', 'Cancel order')
  await expect('document.querySelector("dialog").open', 'Cancellation dialog opens')
  await clickText('dialog button', 'Cancel sample order')
  await includes('This order has been cancelled')
  await changeRoute('/login')
  await includes('Welcome back')
  await screenshot('login-desktop-1440')
  await click('.auth-switch a')
  await onRoute('/register')
  await includes('Join Kpop Haven')
  await field('[name=name]', 'Haven Demo Fan')
  await field('[name=email]', 'fan@example.com')
  await field('[name=phone]', '00000000000')
  await field('[name=password]', 'demo-only-pass')
  await clickText('.auth-form button[type=submit]', 'Preview registration')
  await includes('Form preview complete')
  console.log('Desktop shopping, checkout, payment and tracking flows passed')

  const routes = [
    ['/', 'Your bias called'], ['/shop', 'Find your next favorite'], ['/products/daydream', 'ROMANCE : UNTOLD'],
    ['/cart', 'Almost yours'], ['/checkout', 'How should we get it to you'], ['/payment', 'Choose how to pay'],
    ['/login', 'Welcome back'], ['/register', 'Join Kpop Haven'], ['/account/profile', 'Profile details'],
    ['/account/addresses', 'Saved addresses'], ['/account/orders', 'Order history'], ['/track-order', 'Follow your haul'],
    ['/help', 'How can we help'], ['/order-confirmation', 'Your haul is officially ours to pack'],
  ]
  const overflows = []
  for (const width of [360, 390, 768, 1024, 1440]) {
    await viewport(width)
    for (const [path, title] of routes) {
      await changeRoute(path)
      await includes(title)
      const overflow = await evaluate('Math.max(0, document.documentElement.scrollWidth - innerWidth)')
      if (overflow) {
        const wideElements = await evaluate('[...document.querySelectorAll("main *, footer *, header *")].filter(el => el.getBoundingClientRect().right > innerWidth + 1 && el.clientWidth).slice(0, 10).map(el => el.getAttribute("class") || el.tagName)')
        overflows.push({ width, path, overflow, wideElements })
      }
    }
    console.log(width + 'px: checked ' + routes.length + ' storefront routes')
  }
  assert.deepEqual(overflows, [], 'Horizontal overflow')
  await viewport(390)
  await open('/', 'Your bias called')
  await screenshot('home-mobile-390')
  await click('[aria-label="Open shop menu"]')
  await expect('document.activeElement.textContent === "New & trending"', 'Mobile menu receives focus')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement.textContent === "Albums" && getComputedStyle(document.activeElement).outlineStyle !== "none"', 'Keyboard navigation in the mobile menu')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('document.activeElement.getAttribute("aria-expanded") === "false"', 'Escape closes menu and restores focus')
  await click('[aria-label="Open shop menu"]')
  await click('#store-navigation a[href="/shop?category=lightsticks"]')
  await onRoute('/shop?category=lightsticks')
  await field('select[aria-label="Category"]', 'pre-orders')
  await expect('document.querySelector(".shop-grid").innerText.includes("TOMORROW")', 'Mobile category selection')
  await changeRoute('/shop')
  await includes('6 items')
  await screenshot('shop-mobile-390')
  await open('/products/daydream', 'ROMANCE : UNTOLD')
  await screenshot('product-mobile-390')
  await open('/cart', 'Almost yours')
  await screenshot('bag-mobile-390')
  await open('/checkout', 'How should we get it to you')
  await screenshot('checkout-mobile-390')
  await open('/account', 'Hi, Haven bestie')
  await click('.account-nav a[href="/account/profile"]')
  await onRoute('/account/profile')
  await includes('Profile details')
  await field('.profile-editor input', 'Preview Fan')
  await clickText('.profile-editor button[type=submit]', 'Save profile')
  await includes('Sample profile updated')
  await click('.account-nav a[href="/account/addresses"]')
  await onRoute('/account/addresses')
  await includes('Saved addresses')
  await screenshot('account-mobile-390')
  await click('.account-nav a[href="/account/orders"]')
  await includes('Order history')
  await open('/track-order', 'Follow your haul')
  await clickText('.policy-strip button', 'Cancel order')
  await expect('document.querySelector("dialog").open && document.querySelector("dialog").getBoundingClientRect().width < innerWidth', 'Mobile dialog fits the viewport')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('!document.querySelector("dialog").open', 'Escape dismisses the mobile dialog')
  await open('/products/not-a-product', 'Product unavailable')
  await clickText('.empty button', 'Back to shop')
  await onRoute('/shop')
  await open('/admin', 'Administrative Dashboard')
  await expect('getComputedStyle(document.querySelector(".admin-sidebar")).backgroundColor === "rgb(23, 19, 30)"', 'Admin styling remains scoped')
  await open('/admin/reports/sales', 'Sales report')
  await open('/admin/login', 'Admin login')
  await open('/no-page', 'Page not found')
  await expect('Object.keys(localStorage).length === 1 && Object.keys(JSON.parse(localStorage.getItem("kph-storefront-bag-v1"))[0]).sort().join(",") === "productId,quantity,variantId"', 'Only bag IDs and quantities are persisted')
  assert.deepEqual(errors, [], 'Browser runtime exceptions')
  assert.deepEqual(remoteRequests, [], 'Unplanned remote requests')
  console.log('Mobile menus, keyboard focus, account links, invalid products, direct admin routes and storage isolation passed')
  console.log('Screenshots saved to ' + screenshots)
} finally {
  clearTimeout(timeout)
  socket?.close()
  chrome.kill()
  chrome.stderr.destroy()
}
