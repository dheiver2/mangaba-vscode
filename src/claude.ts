// Motor único da extensão: o Claude Code (CLI `claude`) rodando por trás,
// apontado ao Mangaba Router com a chave do usuário. Toda geração passa por
// aqui — chat, agente, completions, testes, commit.
import { spawn, execFile, execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

export type ClaudeBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }

type InPart = { type: string; text?: string; image_url?: { url: string } }
export interface InMsg { role: string; content: string | InPart[] }

export interface ClaudeOpts {
  routerUrl: string          // raiz do router, com ou sem /v1
  apiKey: string             // chave mr-… do Mangaba Router
  model: string
  claudePath?: string
  cwd?: string
  maxOutputTokens?: number
  maxContextTokens?: number
  signal?: AbortSignal
  onDelta?: (text: string) => void
  /** Modo Agente: o Claude Code usa ferramentas no workspace (cwd). */
  agent?: AgentMode
  /** Provedor ≠ Router: variáveis prontas (providers.ts). Ausente = Mangaba Router. */
  providerEnv?: Record<string, string>
  providerLabel?: string
  /** O provedor exige chave e ela não foi definida. */
  missingKey?: boolean
}

export interface AgentMode {
  /** none: sem terminal · safe: só build/test/install (lista abaixo) · all: tudo menos BASH_DENY */
  commands?: 'none' | 'safe' | 'all'
  maxTurns?: number
  mcpConfig?: Record<string, unknown>   // ex.: navegador para o agente ver a tela
  addDirs?: string[]                    // pastas extras só de leitura (templates)
  templatesDir?: string                 // libera "cp -R <templates>/…" no modo safe
  resume?: string                       // continua a sessão do Claude Code desta conversa
  persist?: boolean                     // guarda a sessão para o próximo pedido
  onSession?: (id: string) => void
  /** Limite de turnos atingido: o trabalho fica salvo e a sessão pode continuar. */
  onMaxTurns?: () => void
  snapshotFile?: string        // JSONL do hook de snapshot (para desfazer)
  hookCommand?: string         // comando que roda resources/snapshot-hook.cjs
  /** Sandbox do SO para o Bash (Seatbelt/bubblewrap): escrita só no workspace, rede só nos domínios listados. */
  sandbox?: { allowedDomains: string[] }
  /** Sem eventos por este tempo = comando travado: encerra só o que começou depois do último evento. */
  stallMs?: number
  onStall?: (killed: string[]) => void
  onTool?: (name: string, input: Record<string, unknown>) => void
}

/** Comandos que o agente nunca roda, mesmo com Bash liberado. */
export const BASH_DENY = [
  'Bash(sudo:*)', 'Bash(rm -rf:*)', 'Bash(curl:*)', 'Bash(wget:*)', 'Bash(git push:*)',
  'Bash(diskutil:*)', 'Bash(mkfs:*)', 'Bash(dd:*)', 'Bash(chmod -R:*)', 'Bash(ssh:*)', 'Bash(scp:*)',
]

/**
 * Comandos de desenvolvimento liberados no modo "safe": instalar, compilar,
 * checar tipos, testar e rodar o servidor de dev — o ciclo construir/corrigir.
 * Qualquer outro comando é negado (em -p o Claude Code não pergunta).
 */
export function safeBash(templatesDir?: string): string[] {
  const cmds = [
    'npm install', 'npm i', 'npm ci', 'npm run', 'npm test', 'npm create vite', 'npm init',
    'npx tsc', 'npx vite', 'npx eslint', 'npx prettier', 'npx vitest', 'npx jest', 'npx playwright test',
    'pnpm install', 'pnpm run', 'pnpm test', 'yarn install', 'yarn run', 'yarn test', 'bun install', 'bun run', 'bun test',
    'node --test', 'node --check', 'tsc',
    'python -m pytest', 'python3 -m pytest', 'pytest', 'pip install -r', 'python -m venv', 'python3 -m venv',
    'go build', 'go test', 'cargo build', 'cargo test', 'dotnet build', 'dotnet test',
    'git init', 'git status', 'git diff', 'git add', 'git commit',
    'mkdir', 'ls', 'pwd', 'lsof -i',
  ]
  const out = cmds.map((c) => `Bash(${c}:*)`)
  return out
}

/** Argumentos de ferramentas do modo Agente (puro, testável). */
export function agentArgs(a: AgentMode): string[] {
  const commands = a.commands ?? 'none'
  const tools = ['Read', 'Write', 'Edit', 'Glob', 'Grep']
  if (commands !== 'none') tools.push('Bash')
  const args = ['--tools', tools.join(','), '--permission-mode', 'acceptEdits', '--max-turns', String(a.maxTurns ?? 150)]
  const allowed: string[] = []
  if (commands === 'all') allowed.push('Bash')
  if (commands === 'safe') allowed.push(...safeBash(a.templatesDir))
  if (a.mcpConfig) {
    args.push('--mcp-config', JSON.stringify(a.mcpConfig))
    for (const name of Object.keys((a.mcpConfig as { mcpServers?: Record<string, unknown> }).mcpServers ?? {})) allowed.push(`mcp__${name}`)
  }
  if (allowed.length) args.push('--allowedTools', ...allowed)
  if (commands !== 'none') args.push('--disallowedTools', ...BASH_DENY)
  for (const d of a.addDirs ?? []) args.push('--add-dir', d)
  if (a.resume) args.push('--resume', a.resume)
  const settings: Record<string, unknown> = {}
  if (a.hookCommand) {
    settings.hooks = { PreToolUse: [{ matcher: 'Write|Edit|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: a.hookCommand, timeout: 10 }] }] }
  }
  if (a.sandbox && commands !== 'none') {
    settings.sandbox = {
      enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false,
      network: { allowedDomains: a.sandbox.allowedDomains, allowLocalBinding: true },
    }
  }
  if (Object.keys(settings).length) args.push('--settings', JSON.stringify(settings))
  return args
}

/** Domínios liberados no sandbox por padrão: registros de pacotes e GitHub. */
export const SANDBOX_DOMAINS = [
  'registry.npmjs.org', 'registry.yarnpkg.com', 'registry.npmmirror.com',
  'pypi.org', 'files.pythonhosted.org',
  'proxy.golang.org', 'sum.golang.org', 'crates.io', 'index.crates.io', 'static.crates.io',
  'github.com', 'codeload.github.com', 'objects.githubusercontent.com', 'raw.githubusercontent.com',
  'nodejs.org', 'api.nuget.org',
]

/** Sandbox do SO disponível no Claude Code (Seatbelt no macOS, bubblewrap no Linux). */
export const sandboxSupported = () => process.platform === 'darwin' || process.platform === 'linux'

/** Descendentes de um processo: pid, idade (s) e comando (macOS/Linux). */
export function descendants(root: number, psOut: string): Array<{ pid: number; age: number; cmd: string }> {
  const rows = psOut.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(Boolean)
    .map((m) => ({ pid: +m![1], ppid: +m![2], age: etimeToSec(m![3]), cmd: m![4] }))
  const kids = new Map<number, typeof rows>()
  for (const r of rows) { const a = kids.get(r.ppid) || []; a.push(r); kids.set(r.ppid, a) }
  const out: Array<{ pid: number; age: number; cmd: string }> = []
  const walk = (p: number) => { for (const k of kids.get(p) || []) { out.push({ pid: k.pid, age: k.age, cmd: k.cmd }); walk(k.pid) } }
  walk(root)
  return out
}
/** "[[dd-]hh:]mm:ss" → segundos. */
export function etimeToSec(e: string): number {
  const [d, rest] = e.includes('-') ? e.split('-') : ['0', e]
  const p = rest.split(':').map(Number)
  while (p.length < 3) p.unshift(0)
  return +d * 86400 + p[0] * 3600 + p[1] * 60 + p[2]
}
/** O que o vigia pode encerrar: comandos recentes, nunca o navegador/MCP. */
export const TEST_RUNNER = /(^|\s|\/)(node(\s+--?\S+)*\s+--test\b|vitest|jest|pytest|mocha)\b/
export function stuckProcesses(list: Array<{ pid: number; age: number; cmd: string }>, idleSec: number, testMaxSec = 300) {
  const safe = (p: { cmd: string }) => !/mcp-navegador|templates-mcp|Google Chrome|chrome|snapshot-hook/i.test(p.cmd)
  const victims = new Set<number>()
  // 1) agente parado: o que começou depois do último evento
  for (const p of list) if (idleSec > 0 && p.age <= idleSec + 5 && safe(p)) victims.add(p.pid)
  // 2) executor de testes vivo há demais (inclusive em segundo plano): servidor que nunca fecha
  for (const p of list) if (p.age > testMaxSec && TEST_RUNNER.test(p.cmd) && safe(p)) victims.add(p.pid)
  return list.filter((p) => victims.has(p.pid))
}

/** Raiz Anthropic do router: o Claude Code acrescenta /v1/messages sozinho. */
export function anthropicBase(url: string): string {
  return url.trim().replace(/\/+$/, '').replace(/\/v1$/, '')
}

/** data:image/png;base64,XXXX → bloco de imagem do Claude. */
export function dataUrlToBlock(url: string): ClaudeBlock | null {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(url)
  return m ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } } : null
}

function partsText(c: string | InPart[]): string {
  if (typeof c === 'string') return c
  return c.map((p) => (p.type === 'text' ? p.text || '' : p.type === 'image_url' ? '[image]' : '')).filter(Boolean).join('\n')
}

/**
 * Converte mensagens no formato de chat (system/user/assistant) para uma
 * chamada do Claude Code: system vira --system-prompt, turnos anteriores viram
 * transcrição em texto e a última mensagem do usuário leva texto + imagens.
 */
export function toClaudeInput(messages: InMsg[]): { system: string; blocks: ClaudeBlock[] } {
  const system = messages.filter((m) => m.role === 'system').map((m) => partsText(m.content)).join('\n\n')
  const turns = messages.filter((m) => m.role !== 'system')
  let lastIdx = -1
  for (let i = turns.length - 1; i >= 0; i--) if (turns[i].role === 'user') { lastIdx = i; break }
  const prior = lastIdx >= 0 ? turns.slice(0, lastIdx) : turns
  const last = lastIdx >= 0 ? turns[lastIdx] : undefined

  const blocks: ClaudeBlock[] = []
  if (prior.length) {
    const tr = prior.map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${partsText(m.content)}`).join('\n\n')
    blocks.push({ type: 'text', text: `<previous_conversation>\n${tr}\n</previous_conversation>` })
  }
  if (last) {
    if (typeof last.content === 'string') blocks.push({ type: 'text', text: last.content })
    else for (const p of last.content) {
      if (p.type === 'text' && p.text) blocks.push({ type: 'text', text: p.text })
      else if (p.type === 'image_url' && p.image_url?.url) {
        const b = dataUrlToBlock(p.image_url.url)
        if (b) blocks.push(b)
      }
    }
  }
  if (!blocks.some((b) => b.type === 'text')) blocks.unshift({ type: 'text', text: '(empty)' })
  return { system, blocks }
}

/** System + contexto + só a última mensagem do usuário (para sessões retomadas). */
export function lastTurnOnly(messages: InMsg[]): InMsg[] {
  let last = -1
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') { last = i; break }
  return messages.filter((m, i) => m.role === 'system' || i === last)
}

/** Acha o executável `claude` (o PATH de apps GUI no macOS não tem o Homebrew). */
export function resolveClaude(configured?: string): string {
  if (configured && configured.trim()) return configured.trim()
  const home = os.homedir()
  const candidates = [
    '/opt/homebrew/bin/claude', '/usr/local/bin/claude',
    path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'),
    path.join(home, '.npm-global/bin/claude'),
    // Windows: o claude.cmd do npm exige shell; o pacote traz o executável nativo.
    ...(process.platform === 'win32' ? [
      path.join(home, '.local', 'bin', 'claude.exe'),
      path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
    ] : []),
  ]
  for (const p of candidates) { try { fs.accessSync(p, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK); return p } catch { /* próximo */ } }
  return process.platform === 'win32' ? 'claude.exe' : 'claude'
}

/** Versão instalada do Claude Code (null se não encontrado). */
export function claudeVersion(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 8000, env: { ...process.env, DISABLE_AUTOUPDATER: '1' } }, (err, out) => {
      const m = /(\d+\.\d+\.\d+)/.exec(String(out || ''))
      resolve(err || !m ? null : m[1])
    })
  })
}

/** Última versão publicada no npm (null se offline). */
export async function latestClaudeVersion(): Promise<string | null> {
  try {
    const r = await fetch('https://registry.npmjs.org/@anthropic-ai/claude-code/latest', { signal: AbortSignal.timeout(6000) })
    return r.ok ? ((await r.json()) as { version?: string }).version || null : null
  } catch { return null }
}

/** Caminho real (segue symlinks) para descobrir como foi instalado. */
export function realClaudePath(bin: string): string {
  try { return fs.realpathSync(bin) } catch { return bin }
}

/** Variáveis do processo: só o Router, nunca a conta Anthropic do usuário. */
export function claudeEnv(o: ClaudeOpts): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.CLAUDECODE
  // Nada do terminal do usuário vaza para o motor: o provedor é o da extensão.
  for (const k of Object.keys(env)) {
    if (/^ANTHROPIC_/.test(k) || /^CLAUDE_CODE_USE_/.test(k) || k === 'AWS_BEARER_TOKEN_BEDROCK') delete env[k]
  }
  const extraPath = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')]
  env.PATH = [env.PATH || '', ...extraPath].filter(Boolean).join(path.delimiter)
  Object.assign(env, o.providerEnv ?? {
    ANTHROPIC_BASE_URL: anthropicBase(o.routerUrl),
    ANTHROPIC_AUTH_TOKEN: o.apiKey,
    ANTHROPIC_MODEL: o.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: o.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: o.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: o.model,
    ANTHROPIC_SMALL_FAST_MODEL: o.model,
  }, {
    API_TIMEOUT_MS: '600000',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  })
  if (o.agent) {
    // Comando travado (ex.: teste que não fecha o servidor) não pode segurar o agente por 10 min.
    env.BASH_DEFAULT_TIMEOUT_MS = '180000'
    env.BASH_MAX_TIMEOUT_MS = '300000'
    // Poucas ferramentas MCP (navegador, templates): carregar todas já, sem busca sob demanda.
    env.ENABLE_TOOL_SEARCH = 'false'
  }
  if (o.agent?.sandbox && o.cwd) {
    const cache = path.join(o.cwd, 'node_modules', '.cache')
    env.npm_config_cache = path.join(cache, 'npm')
    env.npm_config_update_notifier = 'false'
    env.YARN_CACHE_FOLDER = path.join(cache, 'yarn')
    env.PIP_CACHE_DIR = path.join(cache, 'pip')
  }
  // Agente grava arquivos inteiros numa chamada: o limite do chat (4k) cortaria arquivos grandes.
  const maxOut = o.agent ? Math.max(o.maxOutputTokens || 0, 32000) : o.maxOutputTokens
  if (maxOut) env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(maxOut)
  if (o.maxContextTokens) env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(o.maxContextTokens)
  return env
}

/**
 * Roda uma geração no Claude Code e devolve o texto final. Sem ferramentas,
 * sem settings/MCP/sessões do usuário: o Claude Code só conversa com o Router.
 */
export function runClaude(messages: InMsg[], o: ClaudeOpts): Promise<string> {
  // Com --resume o Claude Code já tem a conversa: manda só o pedido novo.
  const { system, blocks } = toClaudeInput(o.agent?.resume ? lastTurnOnly(messages) : messages)
  const args = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--include-partial-messages', '--model', o.model,
    ...(o.agent ? agentArgs(o.agent) : ['--tools', '']),
    '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands',
    ...(o.agent?.persist ? [] : ['--no-session-persistence']),
  ]
  // Modo Agente: ANEXA ao prompt padrão do Claude Code (é ele que informa a
  // pasta de trabalho; sem ele o modelo chuta /home/user e as gravações caem
  // fora do workspace, negadas). Chat puro: substitui (payload mínimo).
  if (o.agent) {
    const where = o.cwd ? `\n\nWorkspace root (absolute path): ${o.cwd}\nAlways read and write files using absolute paths inside this folder.` : ''
    args.push('--append-system-prompt', (system || '') + where)
  } else if (system) args.push('--system-prompt', system)

  return new Promise((resolve, reject) => {
    if (o.providerEnv ? o.missingKey : !o.apiKey) {
      reject(new Error(`${o.providerLabel || 'Mangaba Router'} key not set. Open Mangaba settings (gear icon) to add it.`)); return
    }
    if (!o.model) { reject(new Error(`No model selected for ${o.providerLabel || 'this provider'}. Open Mangaba settings (gear icon) → Model.`)); return }
    if (o.signal?.aborted) { reject(abortError()); return }
    const bin = resolveClaude(o.claudePath)
    const env = claudeEnv(o)
    if (o.agent?.snapshotFile) env.MANGABA_SNAP_FILE = o.agent.snapshotFile
    const child = spawn(bin, args, { cwd: o.cwd || os.homedir(), env, stdio: ['pipe', 'pipe', 'pipe'] })
    let streamed = '', final = '', errText = '', buf = '', stderr = ''
    let settled = false
    // Vigia de comando travado (só no agente, macOS/Linux): o limite do próprio Claude Code
    // não encerra, por exemplo, um `node --test` cujo servidor nunca fecha.
    let lastEvent = Date.now()
    const pendingTools = new Set<string>()   // tool_use sem tool_result: só então "parado" é um comando travado
    const stallMs = o.agent ? (o.agent.stallMs ?? 240000) : 0
    const stallTimer = stallMs && process.platform !== 'win32' ? setInterval(() => {
      const idle = Date.now() - lastEvent
      if (!child.pid) return
      execFile('ps', ['-A', '-o', 'pid=,ppid=,etime=,command='], { maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
        if (err) return
        const victims = stuckProcesses(descendants(child.pid!, String(out)), idle >= stallMs && pendingTools.size ? Math.ceil(idle / 1000) : 0, Math.round(stallMs * 1.25 / 1000))
        if (!victims.length) return
        for (const v of victims) { try { process.kill(v.pid, 'SIGKILL') } catch { /* já saiu */ } }
        lastEvent = Date.now()
        const cmds = victims.map((v) => v.cmd).filter((c) => !/^\S*\/(z|ba)?sh -c /.test(c))
        o.agent?.onStall?.((cmds.length ? cmds : victims.map((v) => v.cmd)).map((c) => c.slice(0, 120)))
      })
    }, Math.min(15000, Math.max(1000, stallMs / 8))) : undefined
    const killTree = (sig: NodeJS.Signals) => {
      if (!child.pid) return
      if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* já saiu */ } return }
      try {
        const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,etime=,command='], { maxBuffer: 8 * 1024 * 1024 }).toString()
        for (const p of descendants(child.pid, out)) { try { process.kill(p.pid, sig) } catch { /* já saiu */ } }
      } catch { /* ps indisponível */ }
      try { child.kill(sig) } catch { /* já saiu */ }
    }
    const onAbort = () => {
      killTree('SIGTERM')
      // Processo que ignora SIGTERM não pode prender o chat: força e libera já.
      const k = setTimeout(() => killTree('SIGKILL'), 2000); k.unref?.()
      setTimeout(() => { if (!settled) { settled = true; reject(abortError()) } }, 2500).unref?.()
    }
    o.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      lastEvent = Date.now()
      buf += chunk
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) handleLine(line)
    })
    const handleLine = (line: string) => {
      {
        if (!line.trim()) return
        let d: any
        try { d = JSON.parse(line) } catch { return }
        if (d.type === 'stream_event') {
          const e = d.event
          if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) {
            let t: string = e.delta.text
            if (!streamed || streamed.endsWith('\n\n')) t = t.replace(/^\s+/, '')   // o modelo abre com quebras de linha
            if (t) { streamed += t; o.onDelta?.(t) }
          }
        } else if (d.type === 'system' && d.subtype === 'init' && d.session_id) {
          o.agent?.onSession?.(String(d.session_id))
        } else if (d.type === 'assistant' && o.agent) {
          for (const b of d.message?.content ?? []) if (b?.type === 'tool_use') { if (b.id) pendingTools.add(String(b.id)); o.agent.onTool?.(String(b.name), b.input ?? {}) }
        } else if (d.type === 'user' && o.agent) {
          for (const b of d.message?.content ?? []) if (b?.type === 'tool_result' && b.tool_use_id) pendingTools.delete(String(b.tool_use_id))
        } else if (d.type === 'result') {
          if (d.subtype === 'error_max_turns' && o.agent) { o.agent.onMaxTurns?.(); final = typeof d.result === 'string' ? d.result : '' }
          else if (d.is_error) errText = String(d.result || d.subtype || 'Claude Code error')
          else final = typeof d.result === 'string' ? d.result : ''
        }
      }
    }
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (c: string) => { stderr += c })
    child.on('error', (e: NodeJS.ErrnoException) => {
      if (stallTimer) clearInterval(stallTimer)
      o.signal?.removeEventListener('abort', onAbort)
      reject(e.code === 'ENOENT'
        ? new Error('Claude Code (claude) not found. Install it (npm i -g @anthropic-ai/claude-code) or set mangaba.claudePath.')
        : e)
    })
    child.on('close', (code) => {
      if (stallTimer) clearInterval(stallTimer)
      o.signal?.removeEventListener('abort', onAbort)
      if (buf.trim()) { handleLine(buf); buf = '' }   // última linha sem \n
      if (settled) return
      settled = true
      if (o.signal?.aborted) { reject(abortError()); return }
      if (errText) { reject(new Error(errText)); return }
      const text = streamed || final
      if (code !== 0 && !text) {
        const tail = stderr.split('\n').filter((l) => l.trim() && !l.includes('unrecognized_model')).slice(-3).join(' ')
        reject(new Error(`Claude Code exited with code ${code}${tail ? `: ${tail.slice(0, 300)}` : ''}`))
        return
      }
      resolve(text.replace(/^\s+/, ''))
    })
    child.stdin.on('error', () => { /* EPIPE: o processo saiu antes de ler; o close já reporta */ })
    child.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: blocks } }) + '\n')
  })
}

function abortError(): Error { const e = new Error('Aborted'); e.name = 'AbortError'; return e }
