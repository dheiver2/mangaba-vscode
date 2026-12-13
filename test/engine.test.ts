// Robustez do motor com um Claude Code falso (sem rede, determinístico).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as path from 'path'
import { runClaude, ClaudeOpts } from '../src/claude'
import { getProvider, providerEnv } from '../src/providers'

const FAKE = path.join(__dirname, 'fixtures/fake-claude.mjs')
const base = (mode: string, extra: Partial<ClaudeOpts> = {}): ClaudeOpts => {
  process.env.FAKE_MODE = mode
  return { routerUrl: 'https://router.example/v1', apiKey: 'mr-teste12345', model: 'm', claudePath: FAKE, ...extra }
}
const user = [{ role: 'user', content: 'oi' }] as Parameters<typeof runClaude>[0]

test('JSON partido entre pacotes e acento cortado no meio dos bytes', async () => {
  const deltas: string[] = []
  const r = await runClaude(user, base('split', { onDelta: (t) => deltas.push(t) }))
  assert.equal(r, 'Olá, ação concluída ✅')
  assert.equal(deltas.join(''), 'Olá, ação concluída ✅')
})
test('última linha sem quebra de linha não se perde', async () => {
  assert.equal(await runClaude(user, base('final-only')), 'só o final')
})
test('linhas corrompidas são ignoradas', async () => {
  assert.equal(await runClaude(user, base('garbage')), 'ok')
})
test('erro do provedor vira mensagem legível', async () => {
  await assert.rejects(runClaude(user, base('error')), /401 chave inválida/)
})
test('travamento do processo mostra código e stderr', async () => {
  await assert.rejects(runClaude(user, base('crash')), /code 3.*panic: algo quebrou/)
})
test('limite de turnos no agente não é erro e avisa', async () => {
  let hit = false
  const r = await runClaude(user, base('maxturns', { agent: { onMaxTurns: () => { hit = true } } }))
  assert.equal(r, 'parcial'); assert.ok(hit)
})
test('sessão e ferramentas são reportadas', async () => {
  const tools: string[] = []; let sid = ''
  await runClaude(user, base('tools', { agent: { onSession: (s) => { sid = s }, onTool: (n, i) => tools.push(n + ':' + i.file_path) } }))
  assert.equal(sid, 'sess-123'); assert.deepEqual(tools, ['Write:/w/a.ts'])
})
test('cancelar mata até processo que ignora SIGTERM (sem travar o chat)', async () => {
  const ac = new AbortController()
  const p = runClaude(user, base('hang-ignore-term', { signal: ac.signal }))
  setTimeout(() => ac.abort(), 300)
  const t0 = Date.now()
  await assert.rejects(p, (e: Error) => e.name === 'AbortError')
  assert.ok(Date.now() - t0 < 6000, `demorou ${Date.now() - t0}ms`)
})
test('processo que sai sem ler a entrada não derruba o host (EPIPE)', async () => {
  const r = await runClaude([{ role: 'user', content: 'x'.repeat(4_000_000) }] as Parameters<typeof runClaude>[0], base('early-exit'))
  assert.equal(r, 'cedo')
})
test('resposta enorme (2 MB numa linha) chega inteira', async () => {
  assert.equal((await runClaude(user, base('big'))).length, 2_000_000)
})
test('binário inexistente: mensagem de instalação', async () => {
  await assert.rejects(runClaude(user, { ...base('ok'), claudePath: '/nao/existe/claude' }), /not found.*npm i -g/)
})
test('env: Router por padrão e nada do terminal vaza', async () => {
  process.env.ANTHROPIC_BASE_URL = 'https://vazou'; process.env.CLAUDE_CODE_USE_VERTEX = '1'; process.env.ANTHROPIC_API_KEY = 'vazou'
  try {
    const { env, args, input } = JSON.parse(await runClaude(user, base('echo')))
    assert.equal(env.ANTHROPIC_BASE_URL, 'https://router.example'); assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'mr-teste12345')
    assert.equal(env.CLAUDE_CODE_USE_VERTEX, undefined); assert.equal(env.ANTHROPIC_API_KEY, undefined)
    assert.equal(env.DISABLE_AUTOUPDATER, '1')
    assert.ok(args.includes('--tools') && args[args.indexOf('--tools') + 1] === '', 'chat sem ferramentas')
    assert.equal(input.message.content.at(-1).text, 'oi')
  } finally { delete process.env.ANTHROPIC_BASE_URL; delete process.env.CLAUDE_CODE_USE_VERTEX; delete process.env.ANTHROPIC_API_KEY }
})
test('env: Bedrock nativo não recebe endpoint nem token do Router', async () => {
  const p = getProvider('bedrock')
  const { env } = JSON.parse(await runClaude(user, base('echo', { providerEnv: providerEnv(p, { fields: { awsRegion: 'sa-east-1' } }, '', 'sonnet'), providerLabel: p.label })))
  assert.deepEqual(env, { CLAUDE_CODE_USE_BEDROCK: '1', AWS_REGION: 'sa-east-1', DISABLE_AUTOUPDATER: '1' })
})
test('agente com sandbox: settings levam sandbox + domínios', async () => {
  const { args } = JSON.parse(await runClaude(user, base('echo', { agent: { commands: 'safe', sandbox: { allowedDomains: ['registry.npmjs.org'] } } })))
  const s = JSON.parse(args[args.indexOf('--settings') + 1])
  assert.equal(s.sandbox.enabled, true); assert.deepEqual(s.sandbox.network.allowedDomains, ['registry.npmjs.org'])
})
