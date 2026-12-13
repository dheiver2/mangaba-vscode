import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

// Um erro de sintaxe no script do webview mata o chat inteiro (o botão Enviar
// para de responder) sem nenhum aviso no build. Este teste barra isso.
test('scripts do webview têm sintaxe válida', () => {
  for (const f of readdirSync('media').filter((n) => n.endsWith('.js') && !n.endsWith('.min.js'))) {
    assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', `media/${f}`], { stdio: 'pipe' }), f)
  }
})
