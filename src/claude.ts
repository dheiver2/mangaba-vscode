// Motor único da extensão: o Claude Code (CLI `claude`) rodando por trás,
// apontado ao Mangaba Router com a chave do usuário. Toda geração passa por
// aqui — chat, agente, completions, testes, commit.
import { spawn } from 'child_process'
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
}

export interface AgentMode {
  allowBash?: boolean          // só com mangaba.commandApproval = never
  maxTurns?: number
  snapshotFile?: string        // JSONL do hook de snapshot (para desfazer)
  hookCommand?: string         // comando que roda resources/snapshot-hook.cjs
  onTool?: (name: string, input: Record<string, unknown>) => void
}

/** Comandos que o agente nunca roda, mesmo com Bash liberado. */
export const BASH_DENY = [
  'Bash(sudo:*)', 'Bash(rm -rf:*)', 'Bash(curl:*)', 'Bash(wget:*)', 'Bash(git push:*)',
  'Bash(diskutil:*)', 'Bash(mkfs:*)', 'Bash(dd:*)', 'Bash(chmod -R:*)', 'Bash(ssh:*)', 'Bash(scp:*)',
]

/** Argumentos de ferramentas do modo Agente (puro, testável). */
export function agentArgs(a: AgentMode): string[] {
  const tools = ['Read', 'Write', 'Edit', 'Glob', 'Grep']
  if (a.allowBash) tools.push('Bash')
  const args = ['--tools', tools.join(','), '--permission-mode', 'acceptEdits', '--max-turns', String(a.maxTurns ?? 50)]
  if (a.allowBash) args.push('--allowedTools', 'Bash', '--disallowedTools', ...BASH_DENY)
  if (a.hookCommand) {
    args.push('--settings', JSON.stringify({
      hooks: { PreToolUse: [{ matcher: 'Write|Edit|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: a.hookCommand, timeout: 10 }] }] },
    }))
  }
  return args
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

/** Acha o executável `claude` (o PATH de apps GUI no macOS não tem o Homebrew). */
export function resolveClaude(configured?: string): string {
  if (configured && configured.trim()) return configured.trim()
  const home = os.homedir()
  const candidates = [
    '/opt/homebrew/bin/claude', '/usr/local/bin/claude',
    path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'),
    path.join(home, '.npm-global/bin/claude'),
  ]
  for (const p of candidates) { try { fs.accessSync(p, fs.constants.X_OK); return p } catch { /* próximo */ } }
  return 'claude'
}

/** Variáveis do processo: só o Router, nunca a conta Anthropic do usuário. */
export function claudeEnv(o: ClaudeOpts): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.CLAUDECODE
  delete env.ANTHROPIC_API_KEY
  const extraPath = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')]
  env.PATH = [env.PATH || '', ...extraPath].filter(Boolean).join(path.delimiter)
  Object.assign(env, {
    ANTHROPIC_BASE_URL: anthropicBase(o.routerUrl),
    ANTHROPIC_AUTH_TOKEN: o.apiKey,
    ANTHROPIC_MODEL: o.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: o.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: o.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: o.model,
    ANTHROPIC_SMALL_FAST_MODEL: o.model,
    API_TIMEOUT_MS: '600000',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  })
  if (o.maxOutputTokens) env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(o.maxOutputTokens)
  if (o.maxContextTokens) env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(o.maxContextTokens)
  return env
}

/**
 * Roda uma geração no Claude Code e devolve o texto final. Sem ferramentas,
 * sem settings/MCP/sessões do usuário: o Claude Code só conversa com o Router.
 */
export function runClaude(messages: InMsg[], o: ClaudeOpts): Promise<string> {
  const { system, blocks } = toClaudeInput(messages)
  const args = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--include-partial-messages', '--model', o.model,
    ...(o.agent ? agentArgs(o.agent) : ['--tools', '']),
    '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands',
  ]
  // Modo Agente: ANEXA ao prompt padrão do Claude Code (é ele que informa a
  // pasta de trabalho; sem ele o modelo chuta /home/user e as gravações caem
  // fora do workspace, negadas). Chat puro: substitui (payload mínimo).
  if (o.agent) {
    const where = o.cwd ? `\n\nWorkspace root (absolute path): ${o.cwd}\nAlways read and write files using absolute paths inside this folder.` : ''
    args.push('--append-system-prompt', (system || '') + where)
  } else if (system) args.push('--system-prompt', system)

  return new Promise((resolve, reject) => {
    if (!o.apiKey) { reject(new Error('Mangaba Router key not set. Run "Mangaba AI: Set API Key (secure)".')); return }
    if (o.signal?.aborted) { reject(abortError()); return }
    const bin = resolveClaude(o.claudePath)
    const env = claudeEnv(o)
    if (o.agent?.snapshotFile) env.MANGABA_SNAP_FILE = o.agent.snapshotFile
    const child = spawn(bin, args, { cwd: o.cwd || os.homedir(), env, stdio: ['pipe', 'pipe', 'pipe'] })
    let streamed = '', final = '', errText = '', buf = '', stderr = ''
    const onAbort = () => child.kill('SIGTERM')
    o.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buf += chunk
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.trim()) continue
        let d: any
        try { d = JSON.parse(line) } catch { continue }
        if (d.type === 'stream_event') {
          const e = d.event
          if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) {
            let t: string = e.delta.text
            if (!streamed || streamed.endsWith('\n\n')) t = t.replace(/^\s+/, '')   // o modelo abre com quebras de linha
            if (t) { streamed += t; o.onDelta?.(t) }
          }
        } else if (d.type === 'assistant' && o.agent?.onTool) {
          for (const b of d.message?.content ?? []) if (b?.type === 'tool_use') o.agent.onTool(String(b.name), b.input ?? {})
        } else if (d.type === 'result') {
          if (d.is_error) errText = String(d.result || d.subtype || 'Claude Code error')
          else final = typeof d.result === 'string' ? d.result : ''
        }
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (c: string) => { stderr += c })
    child.on('error', (e: NodeJS.ErrnoException) => {
      o.signal?.removeEventListener('abort', onAbort)
      reject(e.code === 'ENOENT'
        ? new Error('Claude Code (claude) not found. Install it (npm i -g @anthropic-ai/claude-code) or set mangaba.claudePath.')
        : e)
    })
    child.on('close', (code) => {
      o.signal?.removeEventListener('abort', onAbort)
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
    child.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: blocks } }) + '\n')
  })
}

function abortError(): Error { const e = new Error('Aborted'); e.name = 'AbortError'; return e }
