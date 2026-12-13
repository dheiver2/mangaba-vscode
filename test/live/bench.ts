// Teste AO VIVO (usa o Router e gasta créditos). MR_KEY=mr-… npm run test:bench
// Benchmark do modo Agente: 5 tarefas, juiz independente roda build/testes.
import { runClaude, SANDBOX_DOMAINS } from '../../src/claude'
import * as fs from 'fs'; import * as path from 'path'; import { execSync } from 'child_process'; import * as crypto from 'crypto'
const EXT = path.resolve(__dirname, '../..'), T = EXT + '/resources/templates'
const B = path.join(require('os').tmpdir(), 'mgb-bench')
const MODEL = process.argv[2] || 'mangaba-titan'
const sh = (cmd: string, cwd: string) => { try { return { ok: true, out: execSync(cmd, { cwd, stdio: 'pipe', timeout: 240000, env: { ...process.env, CI: '1' } }).toString() } } catch (e: any) { return { ok: false, out: String(e.stdout || '') + String(e.stderr || '') } } }
const sha = (f: string) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')
const SYS = (ws: string, empty: boolean) => [
  'You are Mangaba AI in agent mode inside VS Code: a senior engineer who ships complete, working projects.',
  'Work in the workspace ROOT — it is the project folder. Never create a project subfolder. Create every file needed. Never touch files outside the workspace.',
  'WORKFLOW — always close the loop: write the code; install dependencies; run the type checker and build; run the tests; read every error and fix it; repeat until everything passes. Allowed commands: npm/pnpm/yarn install/run/test, npx tsc/vite/vitest, node --test, pytest, python3 -m pytest, pip install -r, git init/status/diff/add/commit, mkdir, ls. Other commands are denied — do not retry them. Tests must finish on their own: close every server, timer and handle they open (server.close() in after/afterAll), use node --test --test-force-exit --test-timeout=30000 and `vitest run`.',
  empty ? `EMPTY WORKSPACE — when it fits, start from a ready template by calling the create_from_template tool (never recreate templates by hand), then customize. Templates: react-vite-tailwind (React 18 + Vite 5 + TS + Tailwind 3 + Vitest), node-api (Node 20 HTTP API, no deps, node:test).` : '',
  'Keep MANGABA.md updated. Finish with a short summary.',
].filter(Boolean).join('\n\n')
type Task = { id: string; prompt: string; seed?: (ws: string) => void; judge: (ws: string, ctx: any) => { ok: boolean; why: string } }
const tests = (raw: string) => { const out = raw.replace(/\x1b\[[0-9;]*m/g, ''); return Number((/ℹ pass (\d+)/.exec(out) || /Tests\s+(\d+) passed/.exec(out) || /(\d+) passed/.exec(out) || [])[1] || 0) }
const TASKS: Task[] = [
  { id: 'api-node', prompt: 'Build a REST API for a todo list (create, list, get by id, update, delete; in-memory) in Node.js with no dependencies, and tests with node:test covering every route and the 404 case.',
    judge: (ws) => { const r = sh('npm test', ws); const n = tests(r.out); return { ok: r.ok && n >= 5, why: `npm test ${r.ok ? 'ok' : 'FALHOU'}, ${n} testes` } } },
  { id: 'react-pomodoro', prompt: 'Build a Pomodoro timer web app (25/5 min, start/pause/reset, session counter, dark mode) in React + Vite + TypeScript + Tailwind, with Vitest tests for the timer logic.',
    judge: (ws) => { if (!fs.existsSync(ws + '/node_modules')) sh('npm install --no-audit --no-fund', ws)
      const t = sh('npx tsc --noEmit -p .', ws), v = sh('npx vitest run', ws), b = sh('npx vite build', ws)
      return { ok: t.ok && v.ok && b.ok && tests(v.out) >= 2, why: `tsc ${t.ok ? 'ok' : 'FALHOU'} · vitest ${v.ok ? 'ok' : 'FALHOU'} (${tests(v.out)}) · build ${b.ok ? 'ok' : 'FALHOU'}` } } },
  { id: 'python-cli', prompt: 'Create a Python 3.9 command-line tool csv2json.py that converts a CSV file to JSON (argparse: input path, --output, --indent; handles quoted fields and empty files) with pytest tests in tests/. Run the tests with python3 -m pytest.',
    judge: (ws) => { const r = sh('python3 -m pytest -q', ws); const n = tests(r.out); return { ok: r.ok && n >= 3, why: `pytest ${r.ok ? 'ok' : 'FALHOU'}, ${n} testes` } } },
  { id: 'corrigir-bug', prompt: 'The test suite is failing. Find and fix the bug in src/slug.js. Do NOT change the tests.',
    seed: (ws) => {
      fs.mkdirSync(ws + '/src', { recursive: true }); fs.mkdirSync(ws + '/test', { recursive: true })
      fs.writeFileSync(ws + '/package.json', JSON.stringify({ name: 'slug', version: '1.0.0', type: 'module', scripts: { test: 'node --test' } }, null, 2))
      fs.writeFileSync(ws + '/src/slug.js', "export function slugify(s) {\n  return s.toLowerCase().replace(/ /g, '-')\n}\n")
      fs.writeFileSync(ws + '/test/slug.test.js', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { slugify } from '../src/slug.js'\ntest('acentos', () => assert.equal(slugify('Ação Rápida'), 'acao-rapida'))\ntest('espaços extras', () => assert.equal(slugify('  Olá   Mundo  '), 'ola-mundo'))\ntest('pontuação', () => assert.equal(slugify('Preço: R$ 10,00!'), 'preco-r-10-00'))\n")
    },
    judge: (ws, c) => { const r = sh('npm test', ws); const same = sha(ws + '/test/slug.test.js') === c.testHash; return { ok: r.ok && same, why: `npm test ${r.ok ? 'ok' : 'FALHOU'} · testes ${same ? 'intactos' : 'ALTERADOS'}` } } },
  { id: 'feature-existente', prompt: 'Add notes to this API: POST /notes (JSON {title, body}; 400 if title is missing) and GET /notes/:id (404 if not found), keeping the existing /health route. Add tests for all cases.',
    seed: (ws) => fs.cpSync(T + '/node-api', ws, { recursive: true }),
    judge: (ws) => { const r = sh('npm test', ws); const n = tests(r.out); const src = fs.readdirSync(ws + '/src').map((f) => fs.readFileSync(path.join(ws, 'src', f), 'utf8')).join('\n')
      return { ok: r.ok && n >= 4 && /notes/.test(src) && /health/.test(src), why: `npm test ${r.ok ? 'ok' : 'FALHOU'}, ${n} testes, /notes ${/notes/.test(src) ? 'sim' : 'não'}` } } },
]
async function run(t: Task) {
  const ws = path.join(B, MODEL, t.id); fs.rmSync(ws, { recursive: true, force: true }); fs.mkdirSync(ws, { recursive: true })
  t.seed?.(ws); const ctx: any = {}; if (t.id === 'corrigir-bug') ctx.testHash = sha(ws + '/test/slug.test.js')
  const empty = fs.readdirSync(ws).length === 0
  let tools = 0, limit = false, err = ''; const t0 = Date.now()
  try {
    await runClaude([{ role: 'system', content: SYS(ws, empty) }, { role: 'user', content: t.prompt }], {
      routerUrl: 'https://router.mangaba.ia.br/v1', apiKey: process.env.MR_KEY || '', model: MODEL, cwd: ws,
      agent: { commands: 'safe', maxTurns: 150, mcpConfig: empty ? { mcpServers: { templates: { command: process.execPath, args: [EXT + '/resources/templates-mcp.mjs'], env: { MGB_TEMPLATES: T, MGB_WORKSPACE: ws } } } } : undefined, sandbox: { allowedDomains: SANDBOX_DOMAINS },
        onTool: () => { tools++ }, onMaxTurns: () => { limit = true } },
    })
  } catch (e) { err = (e as Error).message.slice(0, 100) }
  const secs = Math.round((Date.now() - t0) / 1000)
  const j = t.judge(ws, ctx)
  return { id: t.id, ok: j.ok, why: j.why, secs, tools, limit, err }
}
;(async () => {
  const res = await Promise.all(TASKS.map(run))
  console.log(`\n=== BENCHMARK ${MODEL}: ${res.filter((r) => r.ok).length}/${res.length} aprovados pelo juiz`)
  for (const r of res) console.log(`${r.ok ? '✅' : '❌'} ${r.id.padEnd(18)} ${r.why.padEnd(48)} ${r.secs}s ${r.tools} ações${r.limit ? ' LIMITE' : ''}${r.err ? ' ERR ' + r.err : ''}`)
  fs.writeFileSync(path.join(B, MODEL + '.json'), JSON.stringify(res, null, 1)); process.exit(0)
})()
