import type { Metric } from 'web-vitals'
import { configured, key, url } from './config'

const consentKey = 'pa-vitals-opt-in-v1'
let stopped = false

export function privacySignal() {
  return (
    navigator.doNotTrack === '1' ||
    (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
  )
}
export function reportingEnabled() {
  try {
    return configured && !privacySignal() && localStorage.getItem(consentKey) === 'yes'
  } catch {
    return false
  }
}

export function setReporting(enable: boolean) {
  if (!enable) stopped = true
  localStorage.setItem(consentKey, enable ? 'yes' : 'no')
}

// Deliberately separate from the signed-in SDK. Never forward an event, ID, URL,
// access token, element name, prompt, raw timing or performance entry.
function report({ name, rating }: Metric) {
  if (stopped || !reportingEnabled()) return
  void fetch(url + '/rest/v1/rpc/record_prompt_vital', {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ vital: name, grade: rating }),
    keepalive: true,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
  }).catch(() => {
    /* Measurements are best effort. Never interrupt a save or retry on unload. */
  })
}

export function beginMonitoring() {
  if (!reportingEnabled() || new URLSearchParams(location.search).has('code')) return
  window.addEventListener('storage', (e) => {
    if ((!e.key || e.key === consentKey) && !reportingEnabled()) stopped = true
  })
  void import('web-vitals')
    .then(({ onCLS, onLCP, onINP }) => {
      if (stopped || !reportingEnabled()) return
      onLCP(report)
      onINP(report)
      onCLS(report)
    })
    .catch(() => {
      /* Unsupported or unavailable measurements leave the app usable. */
    })
}
