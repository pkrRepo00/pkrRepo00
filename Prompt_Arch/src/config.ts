// Public browser configuration only. Never put a Supabase service_role key here.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './origin'
export const SUPABASE_ANON_KEY = SUPABASE_PUBLISHABLE_KEY

const customUrl = import.meta.env.VITE_SUPABASE_URL
const customKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const offline = import.meta.env.VITE_PROMPT_ARCH_OFFLINE === 'true'
export const url = offline ? '' : (customUrl ?? SUPABASE_URL)
export const key = offline ? '' : (customKey ?? SUPABASE_ANON_KEY)
export const configured =
  !offline &&
  !customUrl === !customKey &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  /^sb_publishable_[\w-]+$/.test(key)
