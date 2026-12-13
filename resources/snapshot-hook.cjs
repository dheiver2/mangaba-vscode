// Hook PreToolUse do Claude Code (modo Agente da extensão Mangaba AI).
// Roda ANTES de cada Write/Edit/MultiEdit e guarda o conteúdo original do
// arquivo (ou null se ainda não existia) em MANGABA_SNAP_FILE (JSONL), uma vez
// por arquivo. A extensão usa isso para "Undo Agent Session".
'use strict'
const fs = require('fs')
let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => { raw += c })
process.stdin.on('end', () => {
  try {
    const out = process.env.MANGABA_SNAP_FILE
    const ev = JSON.parse(raw || '{}')
    const file = ev && ev.tool_input && (ev.tool_input.file_path || ev.tool_input.notebook_path)
    if (!out || !file) return
    let seen = ''
    try { seen = fs.readFileSync(out, 'utf8') } catch { /* primeiro registro */ }
    if (seen.split('\n').some((l) => { try { return JSON.parse(l).path === file } catch { return false } })) return
    let before = null
    try { before = fs.readFileSync(file, 'utf8') } catch { /* arquivo novo */ }
    fs.appendFileSync(out, JSON.stringify({ path: file, before }) + '\n')
  } catch { /* nunca bloquear a ferramenta */ }
})
