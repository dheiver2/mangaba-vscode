import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'child_process'
import * as fs from 'fs'; import * as os from 'os'; import * as path from 'path'

const SRV = path.join(__dirname, '../resources/templates-mcp.mjs')
function rpc(ws: string, calls: object[]): Promise<any[]> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [SRV], { env: { ...process.env, MGB_WORKSPACE: ws } })
    let out = ''; p.stdout.on('data', (c) => { out += c })
    p.on('close', () => resolve(out.trim().split('\n').map((l) => JSON.parse(l))))
    for (const c of calls) p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...c }) + '\n')
    p.stdin.end()
  })
}
test('MCP de templates: lista, cria, recusa sobrescrever e nome desconhecido', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'mgb-tpl-'))
  const call = (id: number, name: string) => ({ id, method: 'tools/call', params: { name: 'create_from_template', arguments: { name } } })
  const r = await rpc(ws, [{ id: 1, method: 'initialize', params: {} }, { id: 2, method: 'tools/list' }, call(3, 'node-api'), call(4, 'node-api'), call(5, '../../etc')])
  assert.equal(r[0].result.serverInfo.name, 'mangaba-templates')
  assert.deepEqual(r[1].result.tools[0].inputSchema.properties.name.enum.sort(), ['node-api', 'react-vite-tailwind'])
  assert.ok(!r[2].result.isError, r[2].result.content[0].text)
  for (const f of ['package.json', 'server.js', 'src/app.js', 'test/app.test.js', 'MANGABA.md', '.gitignore']) assert.ok(fs.existsSync(path.join(ws, f)), f)
  assert.ok(r[3].result.isError && /refusing to overwrite/.test(r[3].result.content[0].text))
  assert.ok(r[4].result.isError && /unknown template/.test(r[4].result.content[0].text))
  fs.rmSync(ws, { recursive: true, force: true })
})
