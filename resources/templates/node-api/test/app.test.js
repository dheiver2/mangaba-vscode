import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { handle } from '../src/app.js'

test('GET /health', async () => {
  const srv = createServer(handle).listen(0)
  const { port } = srv.address()
  const r = await fetch(`http://localhost:${port}/health`)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true })
  srv.close()
})
