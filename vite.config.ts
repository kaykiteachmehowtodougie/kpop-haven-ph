import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { assertPublicBuildEnvironment } from './src/services/auth-rules.ts'

export default defineConfig(({ mode }) => {
  assertPublicBuildEnvironment(loadEnv(mode, process.cwd(), 'VITE_'))
  return {
    plugins: [react()],
    server: { host: 'localhost', port: 5173, strictPort: true },
    preview: { host: 'localhost', port: 4173, strictPort: true },
  }
})
