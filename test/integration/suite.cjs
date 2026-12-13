// Suíte executada no extension host do VS Code real. Stubs só na UI (QuickPick,
// InputBox, mensagens, terminal); todo o resto é o código real da extensão.
const vscode = require('vscode')
const fs = require('fs')
const path = require('path')
const assert = require('assert')

const W = vscode.window
const orig = {}
for (const k of ['showQuickPick', 'showInputBox', 'showInformationMessage', 'showWarningMessage', 'showErrorMessage', 'createTerminal', 'withProgress']) orig[k] = W[k]
let ui = {}
const log = { qp: [], ib: [], info: [], warn: [], term: [] }
W.showQuickPick = async (items, opts) => { items = await items; log.qp.push({ items, opts }); return ui.qp ? ui.qp(items, opts) : undefined }
W.showInputBox = async (opts) => { log.ib.push(opts); return ui.ib ? ui.ib(opts) : undefined }
W.showInformationMessage = async (m, ...b) => { log.info.push(String(m)); return ui.info ? ui.info(m, b) : undefined }
W.showWarningMessage = async (m, ...b) => { log.warn.push(String(m)); return ui.warn ? ui.warn(m, b) : undefined }
W.createTerminal = (o) => { const t = { name: o?.name, sent: [], show() {}, sendText(s) { this.sent.push(s) }, dispose() {} }; log.term.push(t); return t }

const cfg = () => vscode.workspace.getConfiguration('mangaba')
const setProvider = (id) => cfg().update('provider', id, vscode.ConfigurationTarget.Global)
/** Abre a engrenagem e devolve os itens exibidos (sem escolher nada). */
async function gear() {
  ui.qp = () => undefined; log.qp = []
  await vscode.commands.executeCommand('mangaba.openSettings')
  const call = log.qp.find((c) => /Settings/.test(c.opts?.title || ''))
  assert.ok(call, 'engrenagem não abriu')
  return { title: call.opts.title, items: call.items.filter((i) => i.kind !== -1 && i.kind !== vscode.QuickPickItemKind.Separator) }
}
const item = (g, re) => g.items.find((i) => re.test(i.label))

const tests = []
const test = (name, fn) => tests.push({ name, fn })

test('ativa e registra todos os comandos do manifesto', async () => {
  const ext = vscode.extensions.getExtension('mangaba-ai.mangaba-ai')
  assert.ok(ext, 'extensão não encontrada'); await ext.activate()
  const have = new Set(await vscode.commands.getCommands(true))
  const missing = ext.packageJSON.contributes.commands.map((c) => c.command).filter((c) => !have.has(c))
  assert.deepStrictEqual(missing, [])
})

test('padrões: Router, comandos seguros, navegador ligado', () => {
  assert.strictEqual(cfg().get('provider'), 'mangaba-router')
  assert.strictEqual(cfg().get('agentCommands'), 'safe')
  assert.strictEqual(cfg().get('agentBrowser'), true)
})

test('engrenagem abre corretamente para os 18 provedores', async () => {
  const ids = vscode.extensions.getExtension('mangaba-ai.mangaba-ai').packageJSON.contributes.configuration.properties['mangaba.provider'].enum
  assert.strictEqual(ids.length, 18)
  const semChave = new Set(['claude-login', 'vertex'])
  const comEndpoint = new Set(['ollama', 'lmstudio', 'custom', 'bedrock', 'vertex', 'foundry'])
  for (const id of ids) {
    await setProvider(id)
    const g = await gear()
    assert.ok(item(g, /Provider/), `${id}: sem item Provider`)
    assert.ok(item(g, /Model/), `${id}: sem item Model`)
    assert.ok(item(g, /Claude Code/), `${id}: sem item Claude Code`)
    assert.strictEqual(!!item(g, /key$/), !semChave.has(id), `${id}: item de chave`)
    assert.strictEqual(!!item(g, /Endpoint|Region and project/), comEndpoint.has(id), `${id}: item de endpoint/região`)
    if (id === 'claude-login') assert.ok(item(g, /Claude account/), 'assinatura: sem item de conta')
    if (id === 'mangaba-router') assert.ok(item(g, /Router URL/), 'router: sem URL')
  }
})

test('assistente: OpenRouter pede chave (valida formato) e mostra modelos ao vivo', async () => {
  await setProvider('mangaba-router')
  let validate
  ui.qp = (items) => items.find((i) => i.id === 'openrouter') || items.find((i) => i.id && /glm|claude|gpt/.test(i.id)) || items.find((i) => i.id)
  ui.ib = (o) => { if (/API key/.test(o.title)) { validate = o.validateInput; return 'sk-or-v1-' + 'a'.repeat(24) } return undefined }
  log.qp = []
  await vscode.commands.executeCommand('mangaba.selectProvider')
  assert.strictEqual(cfg().get('provider'), 'openrouter')
  assert.ok(validate && validate('chave-errada'), 'deveria recusar chave fora do formato')
  assert.strictEqual(validate('sk-or-v1-' + 'b'.repeat(20)), null)
  const modelPick = log.qp.find((c) => /model/.test(c.opts?.title || ''))
  assert.ok(modelPick, 'não abriu a escolha de modelo')
  assert.ok(modelPick.items.filter((i) => i.id).length > 50, `poucos modelos ao vivo: ${modelPick.items.length}`)
  const g = await gear()
  assert.match(item(g, /key$/).description, /saved/)
  assert.match(item(g, /Model/).description, /\//, 'modelo do OpenRouter deveria ter prefixo de laboratório')
})

test('assistente: Ollama pede endpoint e lista modelos locais (ou permite digitar)', async () => {
  ui.qp = (items) => items.find((i) => i.id === 'ollama') || items.find((i) => i.id) || items[0]
  ui.ib = (o) => (/endpoint/.test(o.title) ? 'http://127.0.0.1:9/v1/' : /model ID/.test(o.title) ? 'qwen3:8b' : undefined)
  await vscode.commands.executeCommand('mangaba.selectProvider')
  assert.strictEqual(cfg().get('provider'), 'ollama')
  let g = await gear()
  for (let i = 0; i < 25 && item(g, /Model/).description !== 'qwen3:8b'; i++) { await new Promise((r) => setTimeout(r, 200)); g = await gear() }
  assert.strictEqual(item(g, /Endpoint/).description, 'http://127.0.0.1:9', 'endpoint deveria ser normalizado (sem /v1 e barra)')
  assert.strictEqual(item(g, /Model/).description, 'qwen3:8b', 'gear: ' + JSON.stringify(g.items.map((x) => x.label + '=' + x.description)) + ' ; 'modelo digitado deveria ficar salvo; titles: ' + JSON.stringify(log.ib.map((o) => o.title)) + ' qp: ' + JSON.stringify(log.qp.map((c) => c.opts && c.opts.title)))
})

test('cada provedor lembra a própria chave/modelo ao alternar', async () => {
  await setProvider('openrouter')
  let g = await gear()
  assert.match(item(g, /key$/).description, /saved/, 'OpenRouter perdeu a chave')
  await setProvider('deepseek')
  g = await gear()
  assert.match(item(g, /key$/).description, /not set/, 'DeepSeek não deveria herdar a chave do OpenRouter')
  assert.match(g.title, /DeepSeek/)
})

test('Bedrock: assistente pede região e perfil', async () => {
  await setProvider('mangaba-router')
  const asked = []
  ui.qp = (items) => items.find((i) => i.id === 'bedrock') || items.find((i) => i.id) || items[0]
  ui.ib = (o) => { asked.push(o.title); return /region/.test(o.title) ? 'sa-east-1' : /profile/.test(o.title) ? 'dev' : undefined }
  await vscode.commands.executeCommand('mangaba.selectProvider')
  assert.strictEqual(cfg().get('provider'), 'bedrock')
  const g = await gear()
  assert.match(item(g, /Region and project/).description, /sa-east-1 · dev/)
})

test('Novo projeto a partir de template copia os arquivos para o workspace', async () => {
  ui.qp = (items) => items.find((i) => i.id === 'node-api')
  await vscode.commands.executeCommand('mangaba.newProject')
  const ws = process.env.MGB_IT_WS
  for (const f of ['package.json', 'server.js', 'src/app.js', 'test/app.test.js', 'MANGABA.md']) assert.ok(fs.existsSync(path.join(ws, f)), `faltou ${f}`)
})

test('Update Claude Code escolhe o comando certo e roda no terminal', async () => {
  log.term = []
  await vscode.commands.executeCommand('mangaba.updateClaude')
  const t = log.term.find((x) => /Claude Code update/.test(x.name || ''))
  assert.ok(t, 'terminal não criado')
  assert.match(t.sent.join(' '), /npm install -g @anthropic-ai\/claude-code@latest|brew upgrade|update/)
})

test('Reset Agent Memory confirma ao usuário', async () => {
  log.info = []
  await vscode.commands.executeCommand('mangaba.resetAgentSession')
  assert.ok(log.info.some((m) => /agent memory/i.test(m)))
})

test('volta ao Router sem perder nada', async () => {
  await setProvider('mangaba-router')
  const g = await gear()
  assert.ok(item(g, /Router URL/)); assert.match(g.title, /Mangaba Router/)
})

module.exports.run = async () => {
  let fail = 0
  for (const t of tests) {
    ui = {}
    const t0 = Date.now()
    try { await Promise.race([t.fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout de 30 s')), 30000))]); console.log(`  ✔ ${t.name} (${Date.now() - t0}ms)`) }
    catch (e) { fail++; console.log(`  ✘ ${t.name}\n      ${e && e.message}`) }
  }
  console.log(`\n${tests.length - fail}/${tests.length} integration tests passed`)
  Object.assign(W, orig)
  if (fail) throw new Error(`${fail} integration test(s) failed`)
}
