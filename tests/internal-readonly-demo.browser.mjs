import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'

const origin = 'http://localhost:4196'
const userId = '960f8c2d-d2a7-4642-a440-000000000023'
const token = 'e30.' + Buffer.from(JSON.stringify({ session_id: userId, exp: Date.now() / 1000 + 3600 })).toString('base64url') + '.fixture'
const catalog = [{ product_id: 'reviewed-product', slug: 'reviewed-album', name: 'Fictional album', category: 'albums',
  artist: 'Fixture artist', price_centavos: 150000, featured: true, variant_id: 'reviewed-variant', label: 'Standard', in_stock: true, images: [] }]
const order = { reference: 'DEMO-ORDER', branch: 'Bacolod', fulfillment: 'placed', payment: 'unpaid', total_centavos: 150000 }
const visits = []

function mock(path, request, body) {
  if (path === '/rest/v1/rpc/read_application_environment') return [200, 'development']
  if (path === '/rest/v1/rpc/read_internal_demo_catalog') return [200, catalog]
  if (path === '/auth/v1/token' && body.email === 'operator@example.invalid') return [200, {
    access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture-refresh',
    user: { id: userId, email: body.email, aud: 'authenticated', email_confirmed_at: '2026-12-12T00:00:00Z' },
  }]
  if (request.headers.authorization === `Bearer ${token}`) {
    if (path === '/rest/v1/rpc/read_internal_demo_access') return [200, { role: 'admin' }]
    if (path === '/rest/v1/rpc/read_internal_demo_orders' && body.p_workspace === true) return [200, [order]]
  }
  return [403, { message: 'Fixture operation denied' }]
}

const overrides = {
  VITE_INTERNAL_DEMO: 'true',VITE_APP_ENV: 'development',VITE_SUPABASE_URL: origin,VITE_APPROVED_SUPABASE_URL: origin,
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',VITE_AUTH_CALLBACK_URL: origin + '/auth/callback',
}
const vite = await createServer({ configFile: false, envDir: false, cacheDir: 'supabase/.temp/demo-browser-vite',
  server: { host: 'localhost', port: 4196, strictPort: true },
  define: Object.fromEntries(Object.entries(overrides).map(([name, value]) => ['import.meta.env.' + name, JSON.stringify(value)])),
  plugins: [react(), { name: 'internal-demo-fixtures', configureServer(server) {
    server.middlewares.use(async (request, response, next) => {
      const path = new URL(request.url ?? '/', origin).pathname
      if (!/^\/(rest|auth|storage)\/v1\//.test(path)) return next()
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const payload = Buffer.concat(chunks).toString()
      const [status, value] = mock(path, request, payload ? JSON.parse(payload) : {})
      visits.push([path,status])
      response.writeHead(status, { 'Content-Type': 'application/json', 'X-Supabase-API-Version': '2024-01-01' })
      response.end(JSON.stringify(value))
    })
  } }],
})

let chrome
let socket
const timer = setTimeout(() => { socket?.close(); chrome?.kill(); process.exit(1) },120_000)
try {
  await vite.listen()
  const profile = await mkdtemp(join(tmpdir(), 'kph-internal-demo-'))
  chrome = spawn(process.env.KPH_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new','--disable-gpu','--disable-background-networking','--no-proxy-server','--renderer-process-limit=1',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let port
  for (let i=0;i<100&&!port;i++) {
    try { port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0] } catch { await delay(100) }
  }
  assert.ok(port)
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
  socket=new WebSocket(pages[0].webSocketDebuggerUrl)
  await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail})
  let counter=0
  const pending=new Map()
  socket.onmessage=({data})=>{
    const reply=JSON.parse(data), action=pending.get(reply.id)
    if(action){pending.delete(reply.id);reply.error?action.reject(Error(reply.error.message)):action.resolve(reply.result)}
  }
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    pending.set(++counter,{resolve,reject});socket.send(JSON.stringify({id:counter,method,params}))
  })
  const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value
  async function waitFor(expression) {
    for(let i=0;i<90;i++){
      if(await evaluate(expression).catch(()=>false))return
      await delay(100)
    }
    assert.fail(`${expression}: ${await evaluate('document.body?.innerText')} ${JSON.stringify(visits)}`)
  }
  const text=value=>waitFor('document.body?.innerText.includes('+JSON.stringify(value)+')')
  const open=path=>call('Page.navigate',{url:origin+path})
  await open('/products/reviewed-album')
  await text('Fictional album')
  assert.equal(await evaluate('document.querySelector("article img").getAttribute("src")'),'/storefront/catalog-placeholder.svg')
  await open('/checkout')
  await text('This operation is unavailable')
  await open('/admin')
  await text('Administrator sign-in')
  await evaluate(`document.querySelector('[name=email]').value='unapproved@example.invalid';
    document.querySelector('[name=password]').value='fictional-fixture';document.querySelector('form').requestSubmit()`)
  await text('Unable to sign in')
  await evaluate(`document.querySelector('[name=email]').value='operator@example.invalid';
    document.querySelector('[name=password]').value='fictional-fixture';document.querySelector('form').requestSubmit()`)
  await text('Admin dashboard')
  await text('DEMO-ORDER')
  assert.equal(await evaluate('document.body.innerText.includes("Save changes")'),false)
  console.log('Read-only storefront, placeholder media, blocked checkout, rejected sign-in and fictional admin order passed.')
} finally {
  clearTimeout(timer)
  socket?.close()
  chrome?.kill()
  await vite.close()
}
