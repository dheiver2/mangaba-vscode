#!/usr/bin/env node
// Claude Code falso para testes de robustez do motor. Comportamento via FAKE_MODE.
const mode = process.env.FAKE_MODE || 'ok'
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n')
const delta = (t) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const main = async () => {
  if (mode === 'early-exit') { out({ type: 'result', result: 'cedo' }); process.exit(0) }
  let input = ''
  for await (const c of process.stdin) input += c
  switch (mode) {
    case 'split': {
      // JSON partido entre escritas e um "ç"/"ã" cortado no meio dos bytes; última linha sem \n.
      const line = Buffer.from(JSON.stringify(delta('Olá, ação ')) + '\n' + JSON.stringify(delta('concluída ✅')) + '\n')
      const cut = line.indexOf(Buffer.from('ç')) + 1
      process.stdout.write(line.subarray(0, 7)); await sleep(20)
      process.stdout.write(line.subarray(7, cut)); await sleep(20)
      process.stdout.write(line.subarray(cut)); await sleep(20)
      process.stdout.write(JSON.stringify({ type: 'result', result: 'Olá, ação concluída ✅' }))  // sem \n
      return
    }
    case 'final-only': process.stdout.write(JSON.stringify({ type: 'result', result: 'só o final' })); return
    case 'garbage': process.stdout.write('lixo\n{quebrado\n\n' + JSON.stringify(delta('ok')) + '\n[1,2]\n'); out({ type: 'result', result: 'ok' }); return
    case 'error': out({ type: 'result', is_error: true, result: 'API Error: 401 chave inválida' }); return
    case 'crash': process.stderr.write('panic: algo quebrou\n'); process.exit(3)
    case 'maxturns': out(delta('parcial')); out({ type: 'result', subtype: 'error_max_turns', is_error: true, result: '' }); return
    case 'tools':
      out({ type: 'system', subtype: 'init', session_id: 'sess-123' })
      out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/w/a.ts' } }, { type: 'text', text: 'x' }] } })
      out(delta('feito')); out({ type: 'result', result: 'feito' }); return
    case 'hang-ignore-term':
      process.on('SIGTERM', () => {}); out({ type: 'system', subtype: 'init', session_id: 's' }); setInterval(() => {}, 1000); return
    case 'echo': {
      const pick = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(ANTHROPIC_|CLAUDE_CODE_USE_|AWS_REGION|DISABLE_AUTOUPDATER)/.test(k)))
      out({ type: 'result', result: JSON.stringify({ env: pick, args: process.argv.slice(2), input: JSON.parse(input) }) }); return
    }
    case 'big': out(delta('x'.repeat(2_000_000))); out({ type: 'result', result: '' }); return
    default: out(delta('ok')); out({ type: 'result', result: 'ok' })
  }
}
main()
