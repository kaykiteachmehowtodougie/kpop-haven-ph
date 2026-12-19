import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig, normalizePath } from 'vite'

const connectedBackend = normalizePath(resolve(import.meta.dirname, 'src/services/supabase'))
const fictionalBackend = resolve(import.meta.dirname, 'src/presentation/backend.ts')
const deploymentFolder = resolve(import.meta.dirname, 'dist-presentation/kpop-haven-ph-presentation')

const contentPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
].join('; ')

function presentationOnly() {
  return {
    name: 'kph-presentation-only',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null
      const resolved = normalizePath(resolve(importer, '..', source)).replace(/\.ts$/, '')
      return resolved === connectedBackend ? fictionalBackend : null
    },
    moduleParsed(module) {
      const id = normalizePath(module.id)
      if (id === connectedBackend + '.ts' || id.includes('/@supabase/')) {
        this.error('The connected backend or SDK must never enter the presentation build.')
      }
    },
    transformIndexHtml: {
      order: 'pre',
      handler() {
        return [
          { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentPolicy }, injectTo: 'head-prepend' },
          { tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow, noarchive' }, injectTo: 'head' },
          { tag: 'link', attrs: { rel: 'stylesheet', href: '/src/presentation/banner.css' }, injectTo: 'head' },
          {
            tag: 'aside',
            attrs: { class: 'presentation-notice', 'aria-label': 'Presentation only' },
            children: '<strong>Presentation only</strong><span>Fictional data. No real accounts, orders or payments.</span>',
            injectTo: 'body-prepend',
          },
        ]
      },
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_redirects', source: '/* /index.html 200\n' })
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: [
          '/*',
          "  Content-Security-Policy: " + contentPolicy + "; frame-ancestors 'none'",
          '  X-Robots-Tag: noindex, nofollow, noarchive',
          '  X-Content-Type-Options: nosniff',
          '  Referrer-Policy: no-referrer',
          '',
        ].join('\n'),
      })
    },
  }
}

export default defineConfig({
  root: import.meta.dirname,
  envDir: false,
  envPrefix: [],
  plugins: [presentationOnly(), react()],
  build: { outDir: deploymentFolder, emptyOutDir: true, sourcemap: false },
})
