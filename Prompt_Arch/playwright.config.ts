import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const binary =
  process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:4191',
    launchOptions: { executablePath: binary },
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4191 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4191',
  },
})
