import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { SUPABASE_URL } from './src/origin.ts'
import config from './vercel.json' with { type: 'json' }

export default defineConfig(({ mode }) => {
  const vars = loadEnv(mode, process.cwd(), 'VITE_')
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = vars
  if (
    (url !== undefined || key !== undefined) &&
    (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !/^sb_publishable_[\w-]+$/.test(key))
  ) {
    throw Error(
      'Provide both VITE_SUPABASE_URL and a browser-safe VITE_SUPABASE_PUBLISHABLE_KEY, or leave both unset.',
    )
  }
  const origin = url ?? SUPABASE_URL
  return {
    plugins: [
      react(),
      {
        name: 'prompt-arch-origin-policy',
        apply: 'build',
        // Intersects with the static Vercel header. Each build permits only its own project.
        transformIndexHtml() {
          return [
            {
              tag: 'meta',
              attrs: {
                'http-equiv': 'Content-Security-Policy',
                content: `connect-src 'self' ${origin}; img-src 'self' blob: ${origin}/storage/v1/; media-src 'self' blob: ${origin}/storage/v1/`,
              },
              injectTo: 'head-prepend',
            },
          ]
        },
      },
    ],
    preview: { headers: Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value])) },
  }
})
