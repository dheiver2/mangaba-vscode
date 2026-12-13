// MCP mínimo: create_from_template copia um template testado para o workspace.
// O `cp -R` pelo terminal exige aprovação manual no Claude Code; por aqui é determinístico.
import { createInterface } from 'node:readline'
import { appendFileSync, cpSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const DIR = resolve(process.env.MGB_TEMPLATES || join(import.meta.dirname, 'templates'))
const WS = resolve(process.env.MGB_WORKSPACE || process.cwd())
const names = () => readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
const send = (o) => process.stdout.write(JSON.stringify(o) + '\n')
const tool = {
  name: 'create_from_template',
  description: `Copy a ready, tested project template into the workspace root (${WS}). Use it first in an empty workspace, then customize. Templates: react-vite-tailwind (React 18 + Vite 5 + TypeScript + Tailwind 3 + Vitest), node-api (Node 20 HTTP API, no dependencies, node:test).`,
  inputSchema: { type: 'object', properties: { name: { type: 'string', enum: names() } }, required: ['name'] },
}
function call(args) {
  const name = String(args?.name || '')
  if (!names().includes(name)) throw new Error(`unknown template "${name}". Available: ${names().join(', ')}`)
  const src = join(DIR, name)
  // Arquivos comuns num repositório recém-criado não bloqueiam o template:
  // .gitignore recebe as linhas que faltam; README/MANGABA.md/LICENSE do usuário ficam como estão.
  const KEEP = new Set(['.gitignore', 'README.md', 'MANGABA.md', 'LICENSE'])
  const same = (f) => { try { return readFileSync(join(WS, f), 'utf8') === readFileSync(join(src, f), 'utf8') } catch { return false } }
  const clash = readdirSync(src).filter((f) => existsSync(join(WS, f)) && !KEEP.has(f) && !same(f))
  if (clash.length) throw new Error(`these files already exist in the workspace, refusing to overwrite: ${clash.join(', ')}`)
  const kept = readdirSync(src).filter((f) => existsSync(join(WS, f)))
  if (kept.includes('.gitignore')) {
    const have = new Set(readFileSync(join(WS, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim()))
    const add = readFileSync(join(src, '.gitignore'), 'utf8').split(/\r?\n/).filter((l) => l.trim() && !have.has(l.trim()))
    if (add.length) appendFileSync(join(WS, '.gitignore'), '\n' + add.join('\n') + '\n')
  }
  cpSync(src, WS, { recursive: true, filter: (from) => { const rel = from.slice(src.length + 1).split(/[\\/]/)[0]; return !rel || !kept.includes(rel) } })
  return `Created ${name} in ${WS}: ${readdirSync(src).join(', ')}${kept.length ? ` (kept your existing ${kept.join(', ')})` : ''}. Next: npm install, then customize and run the tests.`
}
createInterface({ input: process.stdin }).on('line', (line) => {
  let m; try { m = JSON.parse(line) } catch { return }
  const { id, method, params } = m
  if (method === 'initialize') send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mangaba-templates', version: '1.0.0' } } })
  else if (method === 'tools/list') send({ jsonrpc: '2.0', id, result: { tools: [tool] } })
  else if (method === 'tools/call') {
    try { send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: call(params?.arguments) }] } }) }
    catch (e) { send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message) }], isError: true } }) }
  } else if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } })
})
process.stdin.on('end', () => process.exit(0))
