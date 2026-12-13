import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anthropicBase, toClaudeInput, dataUrlToBlock, claudeEnv } from '../src/claude'

test('anthropicBase tira /v1 e barras', () => {
  assert.equal(anthropicBase('https://router.mangaba.ia.br/v1/'), 'https://router.mangaba.ia.br')
  assert.equal(anthropicBase('https://router.mangaba.ia.br'), 'https://router.mangaba.ia.br')
})

test('toClaudeInput: system separado, histórico em transcrição, imagem só na última', () => {
  const r = toClaudeInput([
    { role: 'system', content: 'S1' },
    { role: 'user', content: 'oi' },
    { role: 'assistant', content: 'olá' },
    { role: 'user', content: [{ type: 'text', text: 'veja' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] },
  ])
  assert.equal(r.system, 'S1')
  assert.equal(r.blocks.length, 3)
  assert.match((r.blocks[0] as any).text, /User: oi[\s\S]*Assistant: olá/)
  assert.deepEqual(r.blocks[2], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } })
})

test('dataUrlToBlock rejeita não-base64', () => {
  assert.equal(dataUrlToBlock('https://x/y.png'), null)
})

test('claudeEnv usa só o Router e remove a chave Anthropic', () => {
  process.env.ANTHROPIC_API_KEY = 'sk-ant-xxx'
  const e = claudeEnv({ routerUrl: 'https://router.mangaba.ia.br/v1', apiKey: 'mr-1', model: 'mangaba-titan' })
  assert.equal(e.ANTHROPIC_API_KEY, undefined)
  assert.equal(e.ANTHROPIC_BASE_URL, 'https://router.mangaba.ia.br')
  assert.equal(e.ANTHROPIC_AUTH_TOKEN, 'mr-1')
  assert.equal(e.ANTHROPIC_SMALL_FAST_MODEL, 'mangaba-titan')
})
