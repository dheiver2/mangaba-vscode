// MCP mínimo: create_from_template copia um template testado para o workspace.
// O `cp -R` pelo terminal exige aprovação manual no Claude Code; por aqui é determinístico.
import { createInterface } from 'node:readline'
import { cpSync, existsSync, readdirSync } from 'node:fs'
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
  const clash = readdirSync(src).filter((f) => existsSync(join(WS, f)))
  if (clash.length) throw new Error(`these files already exist in the workspace, refusing to overwrite: ${clash.join(', ')}`)
  cpSync(src, WS, { recursive: true })
  return `Created ${name} in ${WS}: ${readdirSync(src).join(', ')}. Next: npm install, then customize and run the tests.`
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
