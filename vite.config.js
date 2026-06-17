import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { scrapeMiddleware } from './src/server/scrape.js'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'scrape-api',
      configureServer(server) {
        server.middlewares.use('/api/scrape', scrapeMiddleware)
      },
    },
  ],
  server: {
    port: 5174,
    proxy: {
      '/api/anthropic': {
        target: 'https://api.anthropic.com',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/api\/anthropic/, ''),
      },
    },
  },
})
