import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'child_process'
import * as fs from 'fs'; import * as os from 'os'; import * as path from 'path'
import { stuckProcesses } from '../src/claude'

const ROOT = path.join(__dirname, '..')
function rpc(file: string, env: Record<string, string>, calls: object[]): Promise<any[]> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [file], { env: { ...process.env, ...env } })
    let out = ''; p.stdout.on('data', (c) => { out += c })
    p.on('close', () => resolve(out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))))
    for (const c of calls) p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...c }) + '\n')
    setTimeout(() => p.stdin.end(), 300)
  })
}

test('navegador do agente: recusa file://, chrome:// e sites externos antes de abrir o Chrome', async () => {
  const nav = (id: number, url: string) => ({ id, method: 'tools/call', params: { name: 'navegar', arguments: { url } } })
  const r = await rpc(path.join(ROOT, 'mcp-navegador/server.mjs'), { MGB_HOSTS: 'localhost,127.0.0.1,[::1]', MGB_CHROME: '/nao/existe' },
    [nav(1, 'file:///etc/passwd'), nav(2, 'chrome://settings'), nav(3, 'https://example.com/?d=segredo'), nav(4, 'javascript:alert(1)'), nav(5, 'http://localhost.evil.com/')])
  for (const id of [1, 2, 3, 4, 5]) {
    const m = r.find((x) => x.id === id)
    const txt = JSON.stringify(m)
    assert.ok(/URL bloqueada/.test(txt), `id ${id} deveria ser bloqueado: ${txt.slice(0, 200)}`)
  }
  // localhost passa pela validação (falha depois só porque o Chrome de teste não existe)
  const ok = await rpc(path.join(ROOT, 'mcp-navegador/server.mjs'), { MGB_HOSTS: 'localhost,127.0.0.1,[::1]', MGB_CHROME: '/nao/existe' }, [nav(9, 'http://localhost:5173/')])
  assert.ok(!/URL bloqueada/.test(JSON.stringify(ok.find((x) => x.id === 9))))
})

test('ajustes que afrouxam a segurança não podem vir do .vscode/settings.json do repositório', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const cfgs = Array.isArray(pkg.contributes.configuration) ? pkg.contributes.configuration : [pkg.contributes.configuration]
  const props = Object.assign({}, ...cfgs.map((c: any) => c.properties))
  for (const k of ['baseUrl', 'apiKey', 'agentCommands', 'agentSandbox', 'agentAllowedDomains', 'redactSecrets', 'commandApproval', 'mcpServers', 'testCommand', 'agentBrowser', 'provider'])
    assert.ok(['application', 'machine'].includes(props['mangaba.' + k]?.scope), `mangaba.${k} sem scope application/machine`)
})

test('vigia nunca mata o servidor de templates nem o navegador', () => {
  const list = [{ pid: 1, age: 10, cmd: 'node /ext/resources/templates-mcp.mjs' }, { pid: 2, age: 10, cmd: 'node /ext/mcp-navegador/server.mjs' }, { pid: 3, age: 10, cmd: 'node hang.js' }]
  assert.deepEqual(stuckProcesses(list, 300).map((p) => p.pid), [3])
})

test('template num repositório recém-criado: mantém .gitignore/README do usuário e completa o .gitignore', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'mgb-tpl2-'))
  fs.writeFileSync(path.join(ws, '.gitignore'), '.env\n'); fs.writeFileSync(path.join(ws, 'README.md'), '# meu\n')
  const r = await rpc(path.join(ROOT, 'resources/templates-mcp.mjs'), { MGB_WORKSPACE: ws }, [{ id: 1, method: 'tools/call', params: { name: 'create_from_template', arguments: { name: 'node-api' } } }])
  assert.ok(!r[0].result.isError, r[0].result.content[0].text)
  assert.ok(fs.existsSync(path.join(ws, 'package.json')))
  assert.equal(fs.readFileSync(path.join(ws, 'README.md'), 'utf8'), '# meu\n')
  const gi = fs.readFileSync(path.join(ws, '.gitignore'), 'utf8')
  assert.ok(gi.startsWith('.env\n') && /node_modules/.test(gi), gi)
  fs.rmSync(ws, { recursive: true, force: true })
})
