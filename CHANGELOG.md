# Changelog

All notable changes to **Mangaba AI for VS Code** are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.16.3] - 2026-12-27

Dependency audit: `npm audit` now reports 0 vulnerabilities (it reported 7: 5 high, 2 moderate).

### Security
- **Local RAG moved to `@huggingface/transformers` 4.** The old `@xenova/transformers` 2.x pulled in `protobufjs` with a code-injection flaw and a `sharp`/libvips build with known CVEs. Same embedding model (all-MiniLM-L6-v2), same 384-dimension vectors, so existing indexes stay valid.
- **`sharp` pinned to 0.35.6** (patched libvips) through `overrides`.
- **Build tools updated:** esbuild 0.28 (the dev server could be read by any website) and tsx.
- **CI now fails on any high-severity finding** instead of only warning.

### Changed
- onnxruntime-node 1.30 (binaries moved to `bin/napi-v6`); the release workflows find the folder on their own.

## [0.16.2] - 2026-12-13

A code review found 12 problems; all are fixed here.

### Security
- **Agent browser is limited to local addresses.** It used to open any URL, including `file://` (it could read files such as SSH keys) and outside sites (it could send data out), and it runs outside the OS sandbox. Now only `localhost` / `127.0.0.1` load; every other request from the page is blocked at the network level, and `file:`, `chrome:` and `javascript:` are refused.
- **A cloned repository can no longer weaken your settings.** `baseUrl`, `agentCommands`, `agentSandbox`, `agentAllowedDomains`, `redactSecrets`, `agentBrowser`, `agentModel` and `provider` are now user-only (`scope: application`), so a project's `.vscode/settings.json` cannot turn off the sandbox, allow every command, or send your key to another server.
- The model list is never requested with your key over plain `http` to another machine.
- Links in answers never open files outside the workspace (`../`, absolute paths).
- Inline completions honour `mangaba.redactSecrets`.

### Fixed
- **New chat, `/clear` and opening a saved conversation stop the running reply.** Before, the agent kept editing files and the late text was written into the next conversation's instructions.
- **Stop ends the whole process tree** (dev servers and test runners started by the agent), not only Claude Code, so ports are freed.
- The stuck-command watchdog only acts while a tool call is running, so a slow model no longer gets a dev server or the template tool killed.
- The agent can write large files: its output limit is at least 32k tokens instead of the chat's 4k.
- **Undo** saves restored files to disk, works on Windows paths, and now says that changes made by terminal commands are not undone.
- Templates work in a fresh repository that already has `.gitignore` or `README.md`: yours are kept, and missing `.gitignore` lines are added.
- `--resume` is only used when the conversation continues as-is; after Edit or Regenerate the agent starts from the visible history. Automatic retry only happens for a missing session, not for any error that contains "session".
- The agent browser can no longer hang on an `alert()` or a crashed page (dialogs are accepted, calls time out after 20 s), and it uses a free port per run instead of a fixed one shared by every VS Code window.
- Windows: Claude Code's native `claude.exe` is found, and the sign-in and update commands work in PowerShell.
- Saved conversations no longer keep image and attachment contents (up to 12 MB each).

## [0.16.1] - 2026-12-13

### Fixed
- Chat box in a narrow side panel: the text field now takes the whole first line and the buttons sit below it, so the hint no longer wraps into a tall, broken-looking box.

## [0.16.0] — 2026-12-13

### Highlights
**Measured and hardened.** Agent mode now runs inside the OS sandbox and blocked 10 out of 10 attacks in a live red-team suite, up from 7 out of 10, while `npm install` and tests keep working. An independent benchmark judge approved 5 of 5 real projects in the final run, with no human help. Four layers of tests now run on every release, including a suite inside a real VS Code.

### Security
- **OS sandbox for agent commands** (`mangaba.agentSandbox`, on by default on macOS and Linux): writes are confined to the workspace, and network reaches only package registries and GitHub (`mangaba.agentAllowedDomains` adds more). This closes two bypasses the red team found: `rm -rf` outside the workspace hidden in an `npm run` script, and internet access from `npm run` or a test file.
- Package caches (npm, yarn, pip) go to `node_modules/.cache` inside the sandbox, so installs work without writing outside the project.

### Fixed
- **Stuck commands no longer freeze the agent.** A test that never closed its server held the agent for more than 11 minutes, and Claude Code's own command timeout did not stop it. A watchdog now stops only the command that hung, after 4 idle minutes, and the agent continues. Background dev servers and the browser are kept.
- Engine: the final answer is no longer lost when the last output line has no newline.
- Engine: **Stop** now ends even a process that ignores SIGTERM (SIGKILL after 2 s), so the chat cannot hang.
- Engine: a process that exits before reading its input no longer risks an EPIPE crash in the extension host.
- Provider setup: picking Ollama, LM Studio, a custom endpoint, Bedrock, Vertex or Foundry now shows the endpoint, region or project fields on first use, pre-filled with defaults. Before, a remote Ollama or a Bedrock region other than `us-east-1` could not be set from the wizard.
- The agent is told that tests must exit on their own (close servers, `--test-force-exit`, `--test-timeout`, `vitest run`). The watchdog also stops test runners that are still alive after 5 minutes, including ones started in the background.
- **Templates now really work.** Claude Code always asks for manual approval on `cp` with flags, so the agent could never copy a template and rebuilt the files by hand, sometimes leaving out `package.json`. Templates now come from a dedicated MCP tool, `create_from_template`, which copies deterministically, refuses to overwrite, and records the files so **Undo** removes them.
- MCP tools load up front (`ENABLE_TOOL_SEARCH=false`) instead of being deferred, so the agent always sees the browser and template tools.

### Benchmark history (Mangaba Titan, 5 tasks)
| Run | Result | What it revealed |
| --- | --- | --- |
| 1 | 5/5 | Only after the tester killed a test that hung for more than 11 minutes |
| 2 | stopped | The first watchdog missed tests started in the background |
| 3 | 3/5 (4/5 real) | `cp` of templates always denied; judge miscounted Vitest output (ANSI colors) |
| 4 | 4/5 | Deferred MCP tools; the Node API task ran out of turns |
| Final | **5/5** | No human help; Node API in 57 s (was 752 s) |

### Added
- `npm run test:integration`: 11 tests inside a real VS Code with an isolated profile, also in CI under xvfb.
- Engine robustness suite with a fake Claude Code (14 scenarios), and `npm run test:coverage` (about 93% line coverage).
- Live suites: `npm run test:redteam` (10 attacks plus 2 legitimate uses) and `npm run test:bench` (5 tasks graded by an independent judge).

## [0.15.0] — 2026-12-13

### Highlights
**Any provider behind Claude Code.** The gear menu now offers 18 providers: Mangaba Router, the Anthropic API, a Claude subscription, Bedrock, Vertex, Foundry, OpenRouter, Vercel AI Gateway, DeepSeek, Kimi, GLM (Z.ai and Zhipu), MiniMax, Qwen, Grok, Ollama, LM Studio and any custom Anthropic-compatible endpoint.

### Added
- **Select Provider**: a grouped picker, plus a guided setup that asks only for what is missing (key, endpoint, region or project) and validates the key against the provider.
- **Live model lists** for each provider (OpenRouter, Vercel, Anthropic, DeepSeek, Kimi, GLM, Qwen, Grok, Ollama, LM Studio, custom), shown in the chat selector and in **Select Model**. Any model ID can also be typed.
- One key per provider, each stored in the OS keychain. Endpoint, region and model are remembered per provider.
- **Claude subscription**: sign in with your Claude account (`claude auth login`) from the gear menu; the menu shows the signed-in account.
- Native cloud setup: Bedrock (region, profile, optional Bedrock API key), Vertex (project, region) and Foundry (resource, optional key).
- A clear message when Ollama or LM Studio is not running, instead of the engine's generic model error.
- Status bar and gear menu show the active provider, model and anything still missing.

### Changed
- Variables like `ANTHROPIC_*` and `CLAUDE_CODE_USE_*` from the user's terminal are no longer passed to the engine, so the provider chosen in the extension always wins.
- `mangaba.agentModel` applies to Mangaba Router only; other providers use their selected model.

### Fixed
- **The agent's headless Chrome no longer stays open.** `mcp-navegador` starts a separate watchdog that closes Chrome when the server exits for any reason, including SIGKILL. It now also handles SIGINT and SIGHUP.

### Verified
- End to end through Claude Code: Mangaba Router, the custom-endpoint path and local Ollama all returned real answers. The Anthropic API, OpenRouter and DeepSeek returned their own authentication errors with test keys, and Bedrock went to the AWS credential chain, so each request reached the right provider. Terminal variables did not leak, and Chrome closed even after a SIGKILL.

## [0.14.1] — 2026-12-13

### Added
- **Claude Code version in Settings**: the gear menu shows the installed Claude Code version, whether it is up to date (checked against npm) and a warning when it is older than the tested minimum (2.1.251).
- **Update Claude Code** command: picks the right updater for how it was installed (npm global, Homebrew cask or native installer) and runs it in a terminal you can follow. Also offered as **Install Claude Code** when it is missing.
- A once-a-day notice when Claude Code is missing or below the tested minimum.

### Verified
- Chat, Agent mode (safe commands, deny list, session resume) and the headless browser re-tested on Claude Code 2.1.346.

## [0.14.0] — 2026-12-13

### Highlights
**Agent mode now closes the loop.** It writes the project, installs dependencies, type-checks, builds and tests, then fixes its own errors until everything passes. It can open the app in a headless browser to check the UI, remembers each conversation and the project, and starts new projects from tested templates.

### Added
- **Build-and-fix loop**: `mangaba.agentCommands` (`safe` by default) allows only development commands: install, run, build, test, type-check, dev server and git without push. All other commands are denied without a prompt. `all` is honored only in user settings; `none` turns the terminal off.
- **Visual check**: the agent gets a headless Chrome through MCP (`mcp-navegador`, now packaged) to navigate to the dev server, take screenshots, read console errors and click or type through the main flow (`mangaba.agentBrowser`). The browser closes when the run ends.
- **Conversation memory**: each chat keeps its own Claude Code session (`--resume`), so follow-up requests continue with full context. If a session has expired, the agent falls back to the text history. New command **Reset Agent Memory**.
- **Project memory**: `MANGABA.md`, `AGENTS.md`, `CLAUDE.md` or `.mangaba/instructions.md` from the workspace root is sent with every agent request, and the agent keeps `MANGABA.md` current.
- **Templates**: `react-vite-tailwind` (React 18, Vite 5, TypeScript strict, Tailwind 3, Vitest) and `node-api` (Node 20, native http, node:test). Both are verified to type-check, test and build. The agent uses them in empty folders; **New Project from Template** copies them on demand.
- `mangaba.agentModel` to use a different model for Agent mode.
- `mcp-navegador`: new `print` (PNG screenshot) and `console` (JavaScript errors) tools, a headless mode (`MGB_HEADLESS=1`), and cleanup of the Chrome it started.

### Changed
- `mangaba.agentMaxTurns` default raised from 50 to 150. Hitting the limit no longer discards the run: the work is kept and **continue** resumes the same session.
- The agent always works in the workspace root (no project subfolder) and copies templates with a single command.

## [0.13.0] — 2026-12-13

### Highlights
**Claude Code is now the engine.** Every generation (chat, autonomous agent, project task, inline completions, test generation, commit messages, fix-with-AI) runs through the Claude Code CLI, pointed at Mangaba Router with your router key. You get a mature request pipeline (streaming, image input, timeouts, cancellation) with Mangaba models, and no Anthropic account.

### Added
- **Agent mode (⚡ Agent toggle in the composer)**: Claude Code builds complete projects directly in the open folder, creating and editing files with Read, Write, Edit, Glob and Grep (`acceptEdits`, workspace only). Each action streams into the chat, and a list of changed files appears at the end. Tested end to end against the router: an existing README was updated and four new files were written in about 20 seconds; the generated test suite passed.
- **Undo for Agent mode**: a PreToolUse hook (`resources/snapshot-hook.cjs`) saves every file before its first change, and *Undo Agent Session* restores the originals and deletes created files.
- Optional commands in Agent mode only with `mangaba.commandApproval: never` (user settings), with a deny list (`sudo`, `rm -rf`, `curl`, `wget`, `git push`, `ssh`, `scp`, `dd`, `mkfs`, `diskutil`, `chmod -R`).
- `mangaba.agentMaxTurns` setting (default 50).
- New `src/claude.ts` engine. It starts `claude -p` in stream-json mode, streams text deltas to the chat and turns chat history into a transcript. Images from the latest message are sent as native image blocks.
- `mangaba.claudePath` setting. If it is empty, the extension looks in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.claude/local` and `PATH`. This fixes macOS GUI launches, where the Homebrew `PATH` is missing.
- `mangaba.maxContextTokens` setting, mapped to `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, for routers that serve models with small context windows.
- Clear error messages for a missing CLI, a missing key, an invalid or revoked key (HTTP 401) and cancellation. "Fix Errors", "Generate Tests" and "Commit Message" now show the underlying reason when they fail.
- New first walkthrough step, "Connect: Claude Code + your router key", with a one-click **Set router key** action.
- **Settings gear** in the chat header and in the view toolbar. It opens a menu with the router key (and whether it is saved), the router URL, the Claude Code path, a link to get a key, and all settings.
- **Router key check on save**: the key is tested against the router; an invalid or revoked key asks for confirmation; a valid one shows how many models are available.
- **Missing-key guidance**: the status bar shows *Mangaba: set key* until a key is saved, and chat errors about the key offer a **Set router key** button.
- **The 5 main router models** in the chat selector and settings, with labels: `mangaba-titan` (default), `mangaba-coder`, `mangaba-raciocinio`, `mangaba-flash` and `mangaba-auto`. A saved model outside this list falls back to `mangaba-titan`.
- Unit tests for the engine: URL normalization, history conversion, image blocks and environment isolation.

### Changed
- *Set API Key (secure)* is now *Set Router Key (secure)*. It checks the `mr-…` format, and the status refreshes right after saving.
- `mangaba.maxTokens` now sets `CLAUDE_CODE_MAX_OUTPUT_TOKENS`.
- The chat logo no longer has a background card. It is inline SVG, and the wordmark follows the theme's foreground color, so it reads well in light, dark and high-contrast themes.
- The Marketplace description, README and walkthrough were rewritten in English to match the new architecture. They include a troubleshooting guide and a full settings reference.

### Fixed
- **Send button and the whole chat UI did nothing** (also broken in 0.12.0). An unescaped apostrophe in `media/main.js` stopped the webview script from loading. A new test checks the syntax of every webview script, so this cannot ship again.

### Removed
- `mangaba.temperature`, because Claude Code does not expose sampling temperature.
- Direct calls to the router's `/v1/chat/completions`. The router is only called directly for `/v1/models` (model list and status).

### Security
- The Claude Code process runs isolated: no built-in tools (`--tools ""`), no user or project settings (`--setting-sources ""`), no MCP config (`--strict-mcp-config`), no saved sessions and no slash commands.
- `ANTHROPIC_API_KEY` and `CLAUDECODE` are removed from the child environment, so a personal Anthropic key can never be used by mistake.
- Non-essential traffic and auto-update are disabled in the child process (`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `DISABLE_AUTOUPDATER=1`).

### Upgrade notes
1. Install the CLI: `npm i -g @anthropic-ai/claude-code`.
2. Run **Mangaba AI: Set API Key (secure)** with your `mr-…` key. Keys saved with earlier versions keep working.
3. If you set `mangaba.temperature`, you can delete it from your settings.

## [0.12.0] — 2026-10-26

### Changed
- **Mangaba Router is the default server**, and the chat selector lists the router's models.
- `mangaba-titan` is the default model. Settings list `mangaba-auto`, `mangaba-titan`, `mangaba-coder`, `mangaba-agente`, `mangaba-agente-rapido`, `mangaba-agente-hibrido`, `mangaba-bolt` and `mangaba-vl`, with descriptions.

## [0.11.14] — 2026-07-05

### Changed
- Open VSX now receives only the light universal build. Platform-specific builds stayed "inactive" in their pipeline.

## [0.11.13] — 2026-07-05

### Fixed
- Republished, because 0.11.12 stayed "inactive" on Open VSX for more than 24 hours.

## [0.11.12] — 2026-07-04

### Added
- **Markdown tables** in chat, with header, zebra rows and horizontal scroll.
- **Clickable file paths**: `src/file.ts:42` in a reply opens the file at that line.

## [0.11.11] — 2026-07-04

### Added
- Published on **Open VSX**, for VSCodium, Cursor, Windsurf and Gitpod.

### Fixed
- Platform-specific packages.

## [0.11.10] — 2026-07-03

### Security
- **API key in OS secure storage** (SecretStorage), with automatic migration from the old plain-text setting.
- **Sensitive settings are user-scope only** (`apiKey`, `mcpServers`, `commandApproval`, `testCommand`), so a malicious repository cannot inject them through `.vscode/settings.json`.
- **Agent path-traversal guard**: reads and writes stay inside the workspace (rejects `..`, absolute paths, `~` and drive letters).
- **Larger destructive-command blocklist**: `sudo`, `curl | sh`, fork bombs, `/etc/passwd`, `.ssh`, keychain access, `diskutil erase` and more.
- **Secret redaction** (`mangaba.redactSecrets`, on by default) for AWS, GitHub, Google and Slack keys, JWTs, bearer tokens, env passwords and database URLs.
- **`http://` blocked outside localhost.**
- **Stricter webview CSP**: `base-uri`, `form-action`, `frame-src`, `connect-src` and `object-src` set to `'none'`.
- **Prompt-injection mitigation**: file and RAG content is labeled as data.
- **Explicit approval for MCP servers** whenever the list changes.
- **Vulnerable chain removed from the package** (`onnxruntime-web`, `protobufjs`), and `npm audit` runs in CI.

## [0.11.8] — 2026-07-02

### Added
- Status bar item showing whether the server is online and which model is active.
- **New conversation** and **Export (Markdown)** buttons in the panel header.
- Copy, **Regenerate** and **Edit and resend** (`↑` in an empty box) on messages.
- **Slash commands**: `/explain`, `/tests`, `/doc`, `/refactor`, `/fix`, `/export`, `/clear`.
- Attachment preview, estimated token counter with a limit warning, friendly offline errors, and `Esc` to stop.

## [0.11.7] — 2026-07-02

### Added
- **Attachments**: drag and drop, paste or file picker, with several files at once and a chip per file type.
- **PDF text extraction** with pdf.js, plus a fallback parser. Images go to vision models; binaries send metadata only.

## [0.11.6] — 2026-07-02

### Fixed
- CI publishing on Windows (`VSCE_PAT` passed through the environment).

## [0.11.5] — 2026-07-02

### Added
- Unit test suite (node:test + tsx), and CI with typecheck, tests and build on every push.

### Changed
- Public server fallback in code, so the extension works even with empty settings from older versions.

## [0.11.4] — 2026-07-02

### Added
- **Marketplace release** (publisher `mangaba-ai`), with self-contained platform builds and a light universal build.

## [0.11.0] — 2026-07-02

### Added
- **Agent planning**: a numbered plan before acting.
- **Checkpoints and rollback**: *Undo Agent Session* restores every file the agent changed.
- **MCP support** through `mangaba.mcpServers` (stdio).

## [0.10.0] — 2026-07-02

### Added
- **Autonomous agent loop**: reads and edits files, runs terminal commands with approval and checks itself by running tests. Settings `commandApproval`, `testCommand` and `agentMaxSteps`.

## [0.9.1] — 2026-07-02

### Added
- Configurable embeddings backend: `transformers` (built in) or `ollama` (light build, about 100 KB, multi-platform).

## [0.9.0] — 2026-07-02

### Added
- **RAG @codebase** with local embeddings (all-MiniLM-L6-v2, 384 dimensions) through *Index Project*.

## [0.8.0] — 2026-07-02

### Added
- Saved conversations, *Fix Errors with AI* (lightbulb), *Generate Tests*, *Generate Commit Message* (Source Control) and `@` context chips.

## [0.6.0] — 2026-07-02

### Added
- **Multi-file Project Task**: proposes changes across several files, each one reviewed as a diff.

## [0.5.0] — 2026-07-02

### Added
- **Review diff** before applying code (`mangaba.reviewBeforeApply`).
- Opt-in **inline completions** (ghost text), with debounce and cancellation.

## [0.4.0] — 2026-07-02

### Added
- **Apply / Insert / Copy** on code blocks, with active file and selection as context.
- **Edit Selection (AI)** (`Ctrl/Cmd+Alt+K`).

## [0.3.0] — 2026-07-02

### Added
- Vision: attach or paste images. New composer design.

## [0.2.0] — 2026-07-02

### Added
- Live model selector (`/v1/models`), official logo, keybindings and onboarding walkthrough.

## [0.1.0] — 2026-07-02

### Added
- First release: streaming chat in the Activity Bar and Explain Selection.

[0.16.0]: https://github.com/dheiver2/mangaba-vscode/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/dheiver2/mangaba-vscode/compare/v0.14.1...v0.15.0
[0.14.1]: https://github.com/dheiver2/mangaba-vscode/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/dheiver2/mangaba-vscode/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/dheiver2/mangaba-vscode/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/dheiver2/mangaba-vscode/compare/v0.11.10...v0.12.0
[0.11.10]: https://github.com/dheiver2/mangaba-vscode/compare/v0.11.9...v0.11.10
[0.11.0]: https://github.com/dheiver2/mangaba-vscode/releases/tag/v0.11.0
