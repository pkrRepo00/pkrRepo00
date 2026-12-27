import { useEffect, useRef, useState } from 'react'
import { persist, readLibrary, storageKey, type Library } from './model'

const empty: Library = { prompts: [], categories: [] }

function init(owner?: string) {
  let raw = null
  if (owner) return { raw, data: empty, failed: false }
  try {
    raw = localStorage.getItem(storageKey)
    return { raw, data: readLibrary(raw), failed: false }
  } catch {
    return { raw, data: empty, failed: true }
  }
}

// Mounted once per identity. Account data is never cached in guest storage.
export function useLibrary(owner?: string) {
  const [initial] = useState(() => init(owner))
  const raw = useRef(initial.raw)
  const [data, setData] = useState(initial.data)
  const [version, setVersion] = useState<string | null>(null)
  const [loading, setLoading] = useState(!!owner)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  useEffect(() => {
    if (!owner) return
    let live = true
    setLoading(true)
    setError('')
    import('./cloud')
      .then((api) => api.readPersonal(owner))
      .then((result) => {
        if (!live) return
        setData(result.library)
        setVersion(result.revision)
      })
      .catch(() => {
        if (live) setError('Could not load your private library. Check your connection and try again.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [owner, retry])
  async function commit(next: Library) {
    if (initial.failed) throw Error('Library unavailable. Your previous data has been preserved.')
    if (owner) {
      if (error || loading) throw Error('Wait for your library to load before saving.')
      if (busy.current) throw Error('A save is in progress. Please try again shortly.')
      busy.current = true
      setSaving(true)
      try {
        const { writePersonal } = await import('./cloud')
        const revision = await writePersonal(owner, version, next)
        setVersion(revision)
      } finally {
        busy.current = false
        setSaving(false)
      }
    } else {
      try {
        raw.current = persist(next, raw.current, localStorage)
      } catch (e) {
        if (e instanceof Error && !(e instanceof DOMException)) throw e
        throw Error('Could not save. Check browser storage permissions and free space.')
      }
    }
    setData(next)
  }
  return { initial, data, loading, error, saving, commit, reload: () => setRetry((r) => r + 1) }
}
