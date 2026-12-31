import { writeFile } from 'node:fs/promises'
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
  const preview = process.env.VERCEL_ENV === 'preview'
  const offline = vars.VITE_PROMPT_ARCH_OFFLINE === 'true' || (preview && (!url || url === SUPABASE_URL))
  const origin = offline ? '' : (url ?? SUPABASE_URL)
  const media = origin ? ' ' + origin + '/storage/v1/' : ''
  return {
    define: { 'import.meta.env.VITE_PROMPT_ARCH_OFFLINE': JSON.stringify(String(offline)) },
    plugins: [
      react(),
      {
        name: 'prompt-arch-origin-policy',
        apply: 'build',
        // Intersects with the static Vercel header. Each build permits only its own project.
        async writeBundle(_options, bundle) {
          const shell = bundle['index.html']
          if (!shell || shell.type !== 'asset' || typeof shell.source !== 'string')
            throw Error('Missing built HTML shell')
          // Bundle the exact generated shell with the server function, including hashed assets.
          await writeFile(
            'server/generated-shell.mjs',
            'export default ' + JSON.stringify(shell.source) + '\n',
          )
        },
        transformIndexHtml() {
          return [
            {
              tag: 'meta',
              attrs: {
                'http-equiv': 'Content-Security-Policy',
                content: `connect-src 'self'${origin ? ' ' + origin : ''}; img-src 'self' blob:${media}; media-src 'self' blob:${media}`,
              },
              injectTo: 'head-prepend',
            },
            ...(preview || offline
              ? [
                  {
                    tag: 'meta',
                    attrs: { name: 'robots', content: 'noindex, nofollow' },
                    injectTo: 'head' as const,
                  },
                ]
              : []),
          ]
        },
      },
    ],
    preview: { headers: Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value])) },
  }
})
