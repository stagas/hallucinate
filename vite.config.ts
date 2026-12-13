import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { cityShaderPlugin } from './scripts/shaders.ts'

const app = 'http://127.0.0.1:' + (process.env.PORT || 3001)
export default defineConfig({
  plugins: [cityShaderPlugin(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    hmr: true,
    proxy: { '/api': app, '/ws': { target: app, ws: true } },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/storage/**'] },
    watch: { ignored: ['**/storage/**'] }
  }
})
