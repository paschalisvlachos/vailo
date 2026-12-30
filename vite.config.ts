import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isProductionLike = mode === 'production' || env.VITE_APP_ENV === 'staging'

  return {
    base: isProductionLike ? '/app/' : '/',
    plugins: [
      react(),
      tailwindcss(),
    ],
    // Local `/buy` checkout posts to these paths; proxy to production hosting rewrites.
    server: {
      proxy: {
        '/api/plan-checkout': {
          // Apex redirects to www with 301 and drops POST → GET (405). Always hit www.
          target: 'https://www.vailo.app',
          changeOrigin: true,
          secure: true,
        },
        '/api/plan-account-check': {
          target: 'https://www.vailo.app',
          changeOrigin: true,
          secure: true,
        },
        '/api/contact': {
          target: 'https://www.vailo.app',
          changeOrigin: true,
          secure: true,
        },
        // Brochure capture needs listing photos as same-origin bytes; Storage has no CORS for canvas.
        '/__fs': {
          target: 'https://firebasestorage.googleapis.com',
          changeOrigin: true,
          secure: true,
          rewrite: (path) => path.replace(/^\/__fs/, ''),
        },
      },
    },
  }
})
