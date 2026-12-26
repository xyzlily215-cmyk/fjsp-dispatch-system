import assert from 'node:assert/strict'
import test from 'node:test'
import { recognizeAlarm, VisionError } from './alarm-vision.mts'
const png = Buffer.from('89504e470d0a1a0a', 'hex')
const fields = { machineId: 'M-03', occurredAt: '2026-12-26T14:30:00', note: '主轴过热', repairDurationMinutes: null }
function completion(data: unknown) {
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] })
}
test('sends image bytes to official Flash and preserves absent duration', async () => {
  assert.deepEqual(await recognizeAlarm(png, 'test', async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    const body = JSON.parse(String(options?.body))
    assert.equal(body.model, 'deepseek-flash')
    assert.equal(body.messages[1].content[1].image_url.url, 'data:image/png;base64,' + png.toString('base64'))
    return completion(fields)
  }), fields)
})
test('invalid date stays empty and invalid response types cannot reach the form', async () => {
  assert.equal((await recognizeAlarm(png, 'test', async () => completion({ ...fields, occurredAt: '2026-02-30T14:30:00' }))).occurredAt, null)
  await assert.rejects(recognizeAlarm(png, 'test', async () => completion({ ...fields, repairDurationMinutes: 'unknown' })), VisionError)
})
test('reports missing configuration, unsupported image and provider errors', async () => {
  for (const [image, key, upstream, status] of [[png, '', 200, 503], [Buffer.from('text'), 'test', 200, 415], [png, 'test', 429, 429]] as const) {
    await assert.rejects(recognizeAlarm(image, key, async () => new Response('', { status: upstream })), (err: VisionError) => err.status === status)
  }
})
