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

import { agentArgs, BASH_DENY, safeBash, lastTurnOnly } from '../src/claude'
test('agentArgs: sem Bash por padrão, acceptEdits e hook de snapshot', () => {
  const a = agentArgs({ hookCommand: 'node hook.cjs', maxTurns: 40 })
  assert.equal(a[a.indexOf('--tools') + 1], 'Read,Write,Edit,Glob,Grep')
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'acceptEdits')
  assert.equal(a[a.indexOf('--max-turns') + 1], '40')
  assert.ok(!a.includes('--allowedTools'))
  const s = JSON.parse(a[a.indexOf('--settings') + 1])
  assert.equal(s.hooks.PreToolUse[0].hooks[0].command, 'node hook.cjs')
})
test('agentArgs: commands=all libera Bash com bloqueios (só usuário)', () => {
  const a = agentArgs({ commands: 'all' })
  assert.match(a[a.indexOf('--tools') + 1], /Bash/)
  assert.ok(a.includes('Bash(sudo:*)') && a.includes('Bash(git push:*)'))
  assert.ok(BASH_DENY.length >= 8)
})
test('agentArgs: commands=safe libera só build/test/install, nega o resto', () => {
  const a = agentArgs({ commands: 'safe', templatesDir: '/ext/templates' })
  assert.ok(a.includes('Bash(npm install:*)') && a.includes('Bash(npx tsc:*)') && a.includes('Bash(npm run:*)'))
  assert.ok(!a.some((x) => x.startsWith('Bash(cp')), 'cp exige aprovação manual no Claude Code: templates vão por MCP')
  assert.ok(!a.includes('Bash'), 'nunca Bash irrestrito no modo safe')
  assert.ok(a.includes('--disallowedTools'))
  assert.ok(!safeBash().some((p) => /rm|curl|sudo|push/.test(p)))
})
test('agentArgs: navegador MCP, add-dir e resume', () => {
  const a = agentArgs({ mcpConfig: { mcpServers: { navegador: { command: 'node' } } }, addDirs: ['/t'], resume: 'abc' })
  assert.equal(JSON.parse(a[a.indexOf('--mcp-config') + 1]).mcpServers.navegador.command, 'node')
  assert.ok(a.includes('mcp__navegador'))
  assert.equal(a[a.indexOf('--add-dir') + 1], '/t')
  assert.equal(a[a.indexOf('--resume') + 1], 'abc')
})
test('lastTurnOnly mantém system/contexto e só o último pedido', () => {
  const r = lastTurnOnly([
    { role: 'system', content: 's' }, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b' },
    { role: 'system', content: 'ctx' }, { role: 'user', content: 'c' },
  ])
  assert.deepEqual(r.map((m) => m.content), ['s', 'ctx', 'c'])
})

import { descendants, etimeToSec, stuckProcesses, TEST_RUNNER } from '../src/claude'
test('vigia: etime, árvore de processos e o que pode ser encerrado', () => {
  assert.equal(etimeToSec('05'), 5); assert.equal(etimeToSec('01:02'), 62); assert.equal(etimeToSec('1-00:00:10'), 86410)
  const ps = [
    ' 100 1 10:00 claude -p', ' 200 100 09:00 node mcp-navegador/server.mjs', ' 210 200 09:00 /Applications/Google Chrome --headless',
    ' 300 100 08:00 bash -c npm run dev', ' 301 300 08:00 node vite', ' 400 100 04:10 bash -c node --test', ' 401 400 04:10 node --test x.js',
    ' 999 1 00:01 outro processo',
  ].join('\n')
  const d = descendants(100, ps)
  assert.deepEqual(d.map((x) => x.pid).sort(), [200, 210, 300, 301, 400, 401])
  // parado há 255s: só o comando que começou depois do último evento (node --test), nunca vite nem o navegador
  assert.deepEqual(stuckProcesses(d, 255).map((x) => x.pid).sort(), [400, 401])
  // agente ativo (idle 0), mas teste em segundo plano vivo há 6 min: encerra só o teste
  const bg = descendants(100, ps + '\n 500 100 06:00 node --test --test-timeout=30000 a.js\n 501 100 06:00 npx vitest run')
  assert.deepEqual(stuckProcesses(bg, 0).map((x) => x.pid).sort(), [500, 501])
  assert.ok(TEST_RUNNER.test('/opt/homebrew/bin/node --test-concurrency=0 --test x') && !TEST_RUNNER.test('node vite'))
})
