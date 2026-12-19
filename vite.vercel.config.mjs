import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig, normalizePath } from 'vite'
import hosting from './vercel.json' with { type: 'json' }

const sourceRoot = import.meta.dirname
const connectedBackend = normalizePath(resolve(sourceRoot, 'src/services/supabase'))
const offlineBackend = resolve(sourceRoot, 'src/presentation/backend.ts')
const contentPolicy = hosting.headers[0].headers.find(({ key }) => key === 'Content-Security-Policy').value
const documentPolicy = contentPolicy.split('; ').filter(value => !value.startsWith('frame-ancestors ')).join('; ')

const applicationPreview = {
  name: 'kph-application-preview',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || !source.startsWith('.')) return null
    const resolved = normalizePath(resolve(importer, '..', source)).replace(/\.ts$/, '')
    return resolved === connectedBackend ? offlineBackend : null
  },
  moduleParsed(module) {
    const id = normalizePath(module.id)
    if (id === connectedBackend + '.ts' || id.includes('/@supabase/')) {
      this.error('This application preview cannot contain the connected backend or Supabase SDK.')
    }
  },
  transformIndexHtml: {
    order: 'pre',
    handler() {
      return [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: documentPolicy }, injectTo: 'head-prepend' },
        { tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow, noarchive' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'stylesheet', href: '/src/presentation/banner.css' }, injectTo: 'head' },
        {
          tag: 'aside',
          attrs: { class: 'presentation-notice', 'aria-label': 'Application preview' },
          children: '<strong>Application preview</strong><span>Fictional data and simulated actions. No real accounts, orders or payments.</span>',
          injectTo: 'body-prepend',
        },
      ]
    },
  },
}

export default defineConfig({
  root: sourceRoot,
  envDir: false,
  envPrefix: [],
  plugins: [applicationPreview, react()],
  build: { outDir: hosting.outputDirectory, emptyOutDir: true, sourcemap: false },
})
