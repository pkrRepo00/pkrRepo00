import test from 'node:test'
import assert from 'node:assert/strict'
import {
  backup,
  clipboard,
  fieldNames,
  fill,
  mergeFiles,
  normalize,
  persist,
  readLibrary,
  visible,
} from '../src/model.ts'
const empty = { categories: [], prompts: [] }
test('only first-time visitors get starters, and existing library versions remain readable', () => {
  assert.equal(readLibrary(null).prompts.length, 12)
  assert.equal(readLibrary('[]').prompts.length, 0)
  const p = { title: 'My own', content: 'Text', category: 'Custom', mediaId: 'preview-id' }
  assert.equal(readLibrary(JSON.stringify([p])).prompts[0].mediaId, p.mediaId)
  const data = readLibrary(JSON.stringify({ version: 1, prompts: [p], categories: ['Unused'] }))
  assert.deepEqual(data.categories, ['Unused', 'Custom'])
  assert.throws(() => readLibrary('{'))
  assert.throws(() => readLibrary('{"prompts":[null]}'))
})
test('copy fills repeated fields literally, includes metadata with real line breaks, and preserves missing fields', () => {
  const p = normalize({
    content: '{{title}} / {{ title }} / {{x}}',
    model_name: 'Camera',
    duration_seconds: 0,
    fps: 24,
    negative_prompt: 'noise',
  })
  assert.deepEqual(fieldNames(p.content), ['title', 'x'])
  assert.equal(
    clipboard(p, { title: '$&' }),
    '$& / $& / {{x}}\n\nGeneration settings:\nModel / tool: Camera\nDuration: 0 seconds\nFrame rate: 24 fps\n\nNegative prompt (avoid):\nnoise',
  )
  assert.equal(clipboard(p, {}, false), p.content)
  assert.equal(fill('{{constructor}} {{toString}}', {}), '{{constructor}} {{toString}}')
})
test('multiple search terms, metadata, untagged filter and ordering compose without mutating prompts', () => {
  const prompts = readLibrary(null).prompts
  assert.equal(visible(prompts, 'MIDJOURNEY minimal', 'Image', 'Last edited').length, 1)
  assert.equal(visible(prompts, '', 'Untagged', 'Newest first').length, 0)
  assert.equal(visible(prompts, '', '', 'Oldest first')[0].id, prompts.at(-1)?.id)
  assert.equal(prompts[0].id, 'example-0')
})
test('import strips local references, skips duplicates, reports unreadable entries and keeps collections', async () => {
  const files = [
    new File(
      [
        JSON.stringify({
          categories: ['Extra'],
          prompts: [
            {
              id: 'id1',
              mediaId: 'local',
              content: 'Work',
              title: 'Custom',
              category: 'Desk',
              favorite: true,
              model_name: 'abc',
            },
            null,
          ],
        }),
      ],
      'backup.json',
    ),
    new File(['Hello'], 'a-file.md'),
    new File(['bad'], 'bad.json'),
  ]
  const { library, count, skipped } = await mergeFiles(empty, files)
  assert.deepEqual([count, skipped], [2, 2])
  assert.deepEqual(library.categories, ['Extra', 'Desk'])
  assert.notEqual(library.prompts[0].id, 'id1')
  assert.equal(library.prompts[0].mediaId, '')
  const copy = await mergeFiles(empty, [new File([await backup(library)], 'copy.json')])
  assert.equal(copy.library.prompts[0].favorite, true)
  assert.equal(copy.library.prompts[0].modelName, 'abc')
  assert.equal((await mergeFiles(library, files)).count, 0)
})
test('write fails on stale or full storage before the app commits changes', () => {
  const storage = {
    getItem: () => null,
    setItem: () => {
      throw Error('full')
    },
  } as unknown as Storage
  assert.throws(() => persist(empty, 'old', storage), /changed/)
  assert.throws(() => persist(empty, null, storage), /full/)
})
