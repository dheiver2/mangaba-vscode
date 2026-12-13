import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROVIDERS, getProvider, providerEnv, missingSetup, modelsRequest, parseModelList, normalizeBase, effectiveBase } from '../src/providers'

test('catálogo: ids únicos, Router padrão, todo provedor tem grupo e rótulo', () => {
  assert.equal(new Set(PROVIDERS.map((p) => p.id)).size, PROVIDERS.length)
  assert.ok(PROVIDERS.length >= 18)
  assert.equal(getProvider('nao-existe').id, 'mangaba-router')
  for (const p of PROVIDERS) assert.ok(p.label && p.group && p.detail, p.id)
  for (const p of PROVIDERS.filter((x) => !x.native && x.id !== 'custom')) assert.match(p.baseUrl || '', /^https?:\/\//, p.id)
})
test('normalizeBase tira barra e /v1', () => {
  assert.equal(normalizeBase('https://x.com/api/v1/'), 'https://x.com/api')
  assert.equal(effectiveBase(getProvider('ollama'), { baseUrl: 'http://10.0.0.5:11434/' }), 'http://10.0.0.5:11434')
})
test('compatível (OpenRouter): endpoint, token e todos os papéis no modelo escolhido', () => {
  const e = providerEnv(getProvider('openrouter'), {}, 'sk-or-abc', 'z-ai/glm-5.4')
  assert.equal(e.ANTHROPIC_BASE_URL, 'https://openrouter.ai/api')
  assert.equal(e.ANTHROPIC_AUTH_TOKEN, 'sk-or-abc')
  assert.equal(e.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'z-ai/glm-5.4')
  assert.equal(e.ANTHROPIC_API_KEY, undefined)
})
test('local sem chave usa token fictício', () => {
  assert.equal(providerEnv(getProvider('ollama'), {}, '', 'qwen3').ANTHROPIC_AUTH_TOKEN, 'ollama')
})
test('nativos: Anthropic usa ANTHROPIC_API_KEY sem trocar endpoint; nuvens ligam a flag e os campos', () => {
  const a = providerEnv(getProvider('anthropic'), {}, 'sk-ant-xyz', 'opus')
  assert.deepEqual(a, { ANTHROPIC_API_KEY: 'sk-ant-xyz' })
  const b = providerEnv(getProvider('bedrock'), { fields: { awsProfile: 'dev' } }, '', 'sonnet')
  assert.equal(b.CLAUDE_CODE_USE_BEDROCK, '1'); assert.equal(b.AWS_REGION, 'us-east-1'); assert.equal(b.AWS_PROFILE, 'dev')
  assert.equal(b.ANTHROPIC_BASE_URL, undefined)
  const v = providerEnv(getProvider('vertex'), { fields: { vertexProject: 'p1' } }, '', 'opus')
  assert.equal(v.CLAUDE_CODE_USE_VERTEX, '1'); assert.equal(v.ANTHROPIC_VERTEX_PROJECT_ID, 'p1'); assert.equal(v.CLOUD_ML_REGION, 'global')
  assert.deepEqual(providerEnv(getProvider('claude-login'), {}, '', 'opus'), {})
})
test('missingSetup aponta o que falta', () => {
  assert.deepEqual(missingSetup(getProvider('openrouter'), {}, ''), ['key', 'model'])
  assert.deepEqual(missingSetup(getProvider('openrouter'), { model: 'x' }, 'k'), [])
  assert.deepEqual(missingSetup(getProvider('vertex'), {}, ''), ['vertexProject'])
  assert.deepEqual(missingSetup(getProvider('custom'), { model: 'm' }, ''), ['endpoint'])
  assert.deepEqual(missingSetup(getProvider('claude-login'), {}, ''), [])
})
test('modelsRequest monta URL e cabeçalho certos', () => {
  assert.deepEqual(modelsRequest(getProvider('anthropic'), {}, 'k')?.headers, { 'x-api-key': 'k', 'anthropic-version': '2023-06-01' })
  assert.equal(modelsRequest(getProvider('ollama'), {}, '')?.url, 'http://localhost:11434/api/tags')
  assert.equal(modelsRequest(getProvider('custom'), {}, ''), null)
  assert.equal(modelsRequest(getProvider('minimax'), {}, 'k'), null)
  assert.equal(modelsRequest(getProvider('deepseek'), {}, 'k')?.headers.Authorization, 'Bearer k')
})
test('parseModelList entende OpenAI, Ollama e tira variantes de lote', () => {
  assert.deepEqual(parseModelList({ data: [{ id: 'a' }, { id: 'a:batch' }, { id: 'b' }] }), ['a', 'b'])
  assert.deepEqual(parseModelList({ models: [{ name: 'qwen3:8b' }, { model: 'llama3' }] }), ['qwen3:8b', 'llama3'])
  assert.deepEqual(parseModelList(null), [])
})
