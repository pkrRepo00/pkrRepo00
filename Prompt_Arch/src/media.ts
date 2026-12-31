export const formats = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]
export function checkMedia(file: File, cloud: boolean) {
  const max = cloud ? 25 : file.type.startsWith('video/') ? 20 : 5
  if (!formats.includes(file.type) || !file.size || file.size > max * 1024 * 1024)
    throw Error('Choose JPG, PNG, WebP, GIF, MP4, WebM or MOV within the size limit.')
}
let connection: Promise<IDBDatabase> | undefined
function open() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('prompt-arch-media-v1', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('media', { keyPath: 'id' })
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  return connection
}
async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('media', mode)
    const req = action(tx.objectStore('media'))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error || Error('Preview storage unavailable.'))
  })
}
export function mediaKey(owner?: string) {
  return (owner ? 'personal:' + owner + '/' : '') + crypto.randomUUID()
}
function remotePath(id: string) {
  if (!id.startsWith('personal:')) return null
  const path = id.slice('personal:'.length)
  if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(path)) throw Error('Invalid preview reference.')
  return path
}
export async function storeBlob(id: string, blob: Blob) {
  const path = remotePath(id)
  if (!path) return transaction('readwrite', (s) => s.put({ id, blob, type: blob.type }))
  const { personalBucket } = await import('./cloud')
  const { error } = await personalBucket().upload(path, blob, { contentType: blob.type, cacheControl: '0' })
  if (error)
    throw Error(
      /daily private preview upload limit reached/i.test(error.message)
        ? 'Daily private preview upload limit reached (100). Try again after midnight UTC.'
        : 'Could not upload this private preview. Check the file size, connection, or daily upload limit.',
    )
}
export async function removeBlob(id: string) {
  const path = remotePath(id)
  if (!path) return transaction('readwrite', (s) => s.delete(id))
  const { personalBucket } = await import('./cloud')
  const { error } = await personalBucket().remove([path])
  if (error) throw Error('Could not remove the private preview.')
}
export async function getBlob(id: string, signal?: AbortSignal): Promise<Blob | undefined> {
  const path = remotePath(id)
  if (!path) return (await transaction('readonly', (s) => s.get(id)))?.blob
  const { personalBucket } = await import('./cloud')
  const { data, error } = await personalBucket().download(path, {}, { signal })
  if (error) throw Error('Could not read this private preview.')
  return data
}

// JSON backups can carry inline previews. Decode only the exact types accepted by
// the editor and always allocate new local IDs, even for backups from this browser.
export async function encodePreview(mediaId: string) {
  const blob = await getBlob(mediaId)
  if (!blob) throw Error('A preview is unavailable. Remove the missing preview or export without files.')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Could not read a preview file.'))
    reader.readAsDataURL(blob)
  })
}

export function decodePreview(value: unknown) {
  if (typeof value !== 'string') throw Error('Missing preview')
  const split = value.indexOf(',')
  const mime = value.slice(0, split).match(/^data:([a-z]+\/[a-z]+[0-9]*);base64$/)?.[1]
  if (!mime || !formats.includes(mime) || value.length > 28 * 1024 * 1024) throw Error('Invalid preview')
  const binary = atob(value.slice(split + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const file = new File([bytes], 'preview', { type: mime })
  checkMedia(file, false)
  return file
}
