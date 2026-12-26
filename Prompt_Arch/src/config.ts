// Public browser configuration only. Never put a Supabase service_role key here.
export const SUPABASE_URL = 'https://kepjsrbcejwixrvprcpi.supabase.co'
export const SUPABASE_ANON_KEY = 'sb_publishable_DzmB9G0SAS8EC8b_nHyR1g_LNZEKxvj'

const customUrl = import.meta.env.VITE_SUPABASE_URL
const customKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const url = customUrl ?? SUPABASE_URL
export const key = customKey ?? SUPABASE_ANON_KEY
export const configured =
  !customUrl === !customKey &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  /^sb_publishable_[\w-]+$/.test(key)
