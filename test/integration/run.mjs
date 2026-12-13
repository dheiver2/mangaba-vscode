// Roda a suíte DENTRO do VS Code instalado, com perfil e extensões isolados.
// Uso: npm run build && node test/integration/run.mjs
import { runTests } from '@vscode/test-electron'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
import { existsSync } from 'node:fs'
// Usa o VS Code instalado (mac) ou deixa o test-electron baixar o estável (CI).
const local = process.env.VSCODE_EXE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
const exe = existsSync(local) ? local : undefined
const tmp = mkdtempSync(join(tmpdir(), 'mgb-it-'))
const ws = join(tmp, 'workspace')
await import('node:fs').then((fs) => fs.mkdirSync(ws))
try {
  await runTests({
    ...(exe ? { vscodeExecutablePath: exe } : { version: 'stable' }),
    extensionDevelopmentPath: root,
    extensionTestsPath: join(root, 'test/integration/suite.cjs'),
    extensionTestsEnv: { MGB_IT_WS: ws },
    launchArgs: [ws, '--user-data-dir', join(tmp, 'ud'), '--extensions-dir', join(tmp, 'ext'), '--disable-extensions', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust'],
  })
  console.log('INTEGRATION OK')
} catch (e) {
  console.error('INTEGRATION FAILED', e?.message || e); process.exitCode = 1
} finally { rmSync(tmp, { recursive: true, force: true }) }
