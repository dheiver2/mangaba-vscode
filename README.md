# Mangaba AI for VS Code

[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/mangaba-ai.mangaba-ai?label=marketplace&color=E94A12)](https://marketplace.visualstudio.com/items?itemName=mangaba-ai.mangaba-ai)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/mangaba-ai.mangaba-ai?color=3DA639)](https://marketplace.visualstudio.com/items?itemName=mangaba-ai.mangaba-ai)
[![Open VSX](https://img.shields.io/open-vsx/v/mangaba-ai/mangaba-ai?label=open%20vsx&color=C160EF)](https://open-vsx.org/extension/mangaba-ai/mangaba-ai)
[![VS Code](https://img.shields.io/badge/VS%20Code-1.85%2B-007ACC?logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com/)
[![CI](https://github.com/dheiver2/mangaba-vscode/actions/workflows/ci.yml/badge.svg)](https://github.com/dheiver2/mangaba-vscode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

An AI pair programmer that runs **Claude Code** as its engine, served by **Mangaba Router** models hosted in Brazil. You get chat, inline edits, an autonomous agent, local codebase search (RAG) and file analysis in one panel. Your code goes only to the router you configure.

<img src="media/demo.gif" alt="Mangaba AI chat answering with a markdown table and a code block with Apply, Insert and Copy actions" width="420" />

---

## Contents

[Quick start](#quick-start) · [Features](#features) · [Models](#models) · [How it works](#how-it-works) · [Keyboard shortcuts](#keyboard-shortcuts) · [Settings](#settings) · [Privacy and security](#privacy-and-security) · [Enterprise](#enterprise-and-self-hosting) · [Troubleshooting](#troubleshooting) · [FAQ](#faq) · [Release notes](#release-notes)

---

## Quick start

| Step | Action |
| --- | --- |
| 1. Install Claude Code | `npm i -g @anthropic-ai/claude-code` (the extension finds it in Homebrew, `~/.local/bin` or your `PATH`). |
| 2. Add your router key | Command Palette → **Mangaba AI: Set API Key (secure)** → paste your `mr-…` key from [mangabarouter.store](https://mangabarouter.store). |
| 3. Open the chat | Click **Mangaba AI** in the Activity Bar, or press `Cmd+Alt+M` / `Ctrl+Alt+M`. |
| 4. Pick a model | Use the selector at the top of the panel: the 5 main Mangaba Router models. |

The **Mangaba** item in the status bar shows whether the router is reachable and which model is active.

> You do not need an Anthropic account. The extension starts Claude Code with your router key only, and removes any `ANTHROPIC_API_KEY` from that process.

---

## Features

### Agent mode: build and evolve complete projects

Click **⚡ Agent** in the message box and describe what you want, for example *"an expense tracker in React with charts, dark mode and tests"*. Claude Code then works in your open folder like a senior engineer:

| Capability | What it does |
| --- | --- |
| **Writes the project** | Creates and edits every file (Read, Write, Edit, Glob, Grep), inside the workspace only. |
| **Builds and fixes itself** | Installs dependencies, runs the type checker, build and tests, reads the errors and fixes them until everything passes (`mangaba.agentCommands: safe`). |
| **Looks at the UI** | Starts the dev server and uses a headless Chrome (screenshot, console errors, click, type) to check the screen and fix what is wrong (`mangaba.agentBrowser`). |
| **Remembers the conversation** | Each chat keeps its own Claude Code session, so *"now add CSV export"* continues from where it stopped. **Reset Agent Memory** starts fresh. |
| **Remembers the project** | Reads `MANGABA.md` (or `AGENTS.md` / `CLAUDE.md`) on every request, and keeps `MANGABA.md` updated with stack, commands and decisions. |
| **Starts from templates** | In an empty folder it begins from a tested template: React + Vite + TypeScript + Tailwind (Vitest), or a dependency-free Node API. Also available as **New Project from Template**. |
| **Can be undone** | Every file is saved before its first change. **Undo Agent Session** reverts the whole run and deletes created files. |

**Terminal access** (`mangaba.agentCommands`):

| Value | Allowed |
| --- | --- |
| `safe` (default) | Install, run, build and test (npm, pnpm, yarn, bun, tsc, vite, vitest, jest, pytest, go, cargo, dotnet), git without push, mkdir, ls. Everything else is denied. |
| `all` | Any command except the deny list. Only honored in user settings. |
| `none` | No terminal: the agent only writes files and tells you what to run. |

The deny list always blocks `sudo`, `rm -rf`, `curl`, `wget`, `git push`, `ssh`, `scp`, `dd`, `mkfs`, `diskutil` and `chmod -R`. Set `mangaba.agentModel` to use a different model for the agent, and `mangaba.agentMaxTurns` (default 150) for large projects. Claude Code **2.1.251 or newer** is required (tested up to 2.1.346). The gear menu shows your version and offers **Update Claude Code** when a newer one exists. Agent mode needs an open folder; an empty one is fine.

### Chat that knows your code

- Streaming replies with markdown, tables and syntax highlighting.
- **Automatic context**: the active file and selection go with your question (`mangaba.includeActiveFile`).
- **`@` context**: add a file, the current selection, workspace errors or any file you pick.
- **Slash commands**: `/explain`, `/tests`, `/doc`, `/refactor`, `/fix`, `/export`, `/clear`.
- **Clickable paths**: `src/app.ts:42` in a reply opens the file at that line.
- Regenerate, edit and resend (`↑` in an empty box), copy, stop (`Esc`), estimated token counter, saved conversations, Markdown export.

### Attachments and file analysis

Drag and drop, paste (`Cmd/Ctrl+V`) or use the paperclip to attach several files at once. Each file is analyzed on your machine first:

| Type | What is sent |
| --- | --- |
| Code, text, JSON, CSV, logs | The content, with file name and language (truncated at 20,000 characters, with a notice). |
| PDF | Text extracted locally with pdf.js, with a built-in fallback parser. |
| Image | The image itself, for the vision-capable `mangaba-titan`. |
| Other binaries | Name and metadata only. |

Click a chip to preview exactly what will be sent.

### Edit code safely

- **Apply / Insert / Copy** on every code block.
- **Review diff** (current vs. proposed) before anything changes (`mangaba.reviewBeforeApply`).
- **Edit Selection (AI)** (`Cmd/Ctrl+Alt+K`): rewrite the selection from a plain-language instruction.
- **Fix Errors with AI** from the lightbulb, **Generate Tests** from the context menu, **Generate Commit Message** from Source Control.
- **Inline completions** (ghost text, opt-in via `mangaba.inlineCompletions`).

### Autonomous agent

Run **Mangaba AI: Autonomous Agent (task)** and describe the goal. The agent:

1. Writes a numbered plan.
2. Loops with the tools `list`, `read`, `write`, `run`, `mcp` and `done`, up to `mangaba.agentMaxSteps`.
3. Runs terminal commands only with your approval. Destructive commands are always blocked.
4. Checks its own work by running `mangaba.testCommand` and fixing failures.
5. Shows every edit as a diff. **Undo Agent Session** reverts every file the agent changed.

**Project Task (agent)** is the lighter option: one pass that proposes changes across several files, each one reviewed as a diff.

### Codebase search (RAG)

**Index Project (RAG @codebase)** embeds your repository locally, and the chat then retrieves the most relevant snippets for each question.

| Backend | Runs on | Use when |
| --- | --- | --- |
| `transformers` | Inside the extension (all-MiniLM-L6-v2) | You want zero extra setup. Needs the self-contained platform build. |
| `ollama` | Your local Ollama (`nomic-embed-text`) | You use the light universal build. |

Neither backend sends your code anywhere.

### Tools via MCP

Connect any **Model Context Protocol** server over stdio, and the agent can call its tools:

```jsonc
"mangaba.mcpServers": [
  { "name": "fs", "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."] }
]
```

The repository also ships **`mcp-navegador/`**, an MCP server that drives a **separate** Chrome instance with its own profile (`navegar`, `snapshot`, `clicar`, `digitar`, `tecla`, `rolar`, `arrastar`, `ler`). Point `"args"` to `mcp-navegador/server.mjs`. Optional variables: `MGB_CHROME` (Chrome path) and `MGB_PORTA` (default `9333`).

---

## Models

| Model | Best for |
| --- | --- |
| `mangaba-titan` (default) | Most capable: agents, code and images (GPU). |
| `mangaba-coder` | Code generation and the autonomous agent. |
| `mangaba-raciocinio` | Deep reasoning for hard problems. |
| `mangaba-flash` | Fastest replies for quick questions. |
| `mangaba-auto` | Lets the router pick the model for each request. |

All five run through Claude Code and are hosted by Mangaba in Brazil.

## Providers

Claude Code always runs the request. The **gear** in the chat (or **Mangaba AI: Select Provider**) picks who serves the model. It asks only for what is missing (key, endpoint, region), checks the key, and lists the provider's **live** models. You can also type any model ID.

| Group | Providers | How it connects |
| --- | --- | --- |
| Mangaba | **Mangaba Router** (default) | `mr-…` key |
| Anthropic & clouds | **Anthropic API**, **Claude subscription** (Pro / Max / Team), **Amazon Bedrock**, **Google Vertex AI**, **Microsoft Foundry** | Native in Claude Code: API key, Claude sign-in, AWS credentials, gcloud credentials or a Foundry resource |
| Gateways | **OpenRouter**, **Vercel AI Gateway** | One key, hundreds of models |
| Model labs | **DeepSeek**, **Moonshot (Kimi)**, **Z.ai (GLM)**, **Zhipu BigModel**, **MiniMax**, **Alibaba Cloud (Qwen)**, **xAI (Grok)** | Their Anthropic-compatible endpoints |
| Local | **Ollama**, **LM Studio** | On this machine, no key, works offline |
| Custom | **Any endpoint**: LiteLLM, vLLM or another proxy | Any Anthropic Messages-compatible URL. LiteLLM also bridges OpenAI, Gemini, Groq and Mistral |

Each provider keeps its own key (OS keychain), endpoint and model, so switching back and forth costs nothing. Variables like `ANTHROPIC_BASE_URL` set in your terminal never leak into the extension: the provider is always the one chosen in the gear menu. Agent mode, the browser and the templates work the same with every provider. Results depend on the model: small local models rarely handle Agent mode well.

---

## How it works

```text
VS Code panel ──► extension host ──► Claude Code (claude -p) ──► Mangaba Router ──► Mangaba models
                                       Ask: no tools                  /v1/messages
                                       Agent: files + safe commands
                                       + headless browser (MCP)
                                       session resumed per chat
```

- Every generation runs through Claude Code: chat, agent, inline completions, tests and commit messages.
- Claude Code starts with `ANTHROPIC_BASE_URL` set to your router and `ANTHROPIC_AUTH_TOKEN` set to your key. All model slots point at the model you picked.
- The process runs isolated: no user settings, no MCP config and no saved sessions. In **Ask** mode it has no tools. In **Agent** mode it gets file tools limited to the workspace (`acceptEdits`), and a PreToolUse hook saves each file before its first change so the run can be undone.
- Chat history goes into the prompt as a transcript. Images from the latest message are sent as native image blocks.
- The model list and the status check call the router's `/v1/models` directly.

---

## Keyboard shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Open chat | `Cmd+Alt+M` | `Ctrl+Alt+M` |
| Edit selection (AI) | `Cmd+Alt+K` | `Ctrl+Alt+K` |
| Explain selection | `Cmd+Alt+E` | `Ctrl+Alt+E` |
| Accept inline completion | `Tab` | `Tab` |
| Send · new line · stop | `Enter` · `Shift+Enter` · `Esc` | same |
| Edit last message | `↑` in an empty box | same |

The other commands are in the Command Palette under **Mangaba AI**, in the editor context menu, in the lightbulb and in Source Control.

---

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `mangaba.provider` | `mangaba-router` | Who serves the model behind Claude Code (18 options, see [Providers](#providers)). Change it in the gear menu. |
| `mangaba.baseUrl` | `https://router.mangaba.ia.br/v1` | Router root. Claude Code uses it without `/v1`. |
| `mangaba.model` | `mangaba-titan` | Starting model. The chat selector overrides it. |
| `mangaba.claudePath` | auto | Path to the `claude` executable. |
| `mangaba.maxTokens` | `4096` | Maximum output tokens per reply (`CLAUDE_CODE_MAX_OUTPUT_TOKENS`). |
| `mangaba.maxContextTokens` | `0` | Context window Claude Code assumes for the model (`0` = Claude Code default). |
| `mangaba.includeActiveFile` | `true` | Send the active file or selection as context. |
| `mangaba.maxContextChars` | `6000` | Maximum characters of the active file sent. |
| `mangaba.redactSecrets` | `true` | Remove secrets from context and attachments before sending. |
| `mangaba.reviewBeforeApply` | `true` | Show a diff before applying code. |
| `mangaba.inlineCompletions` | `false` | Ghost-text completions while you type. |
| `mangaba.useCodebaseContext` | `true` | Add RAG snippets to the chat. |
| `mangaba.embeddingsBackend` | `transformers` | `transformers` or `ollama`. |
| `mangaba.ollamaEmbedUrl` / `mangaba.ollamaEmbedModel` | `localhost:11434` / `nomic-embed-text` | Ollama embeddings. |
| `mangaba.commandApproval` | `always` | Approval policy for agent terminal commands. User settings only. |
| `mangaba.testCommand` | — | Test command the agent runs to check its work. User settings only. |
| `mangaba.agentMaxSteps` | `12` | Maximum steps of the classic agent loop. |
| `mangaba.agentMaxTurns` | `150` | Maximum Claude Code turns in Agent mode (one per tool call). |
| `mangaba.agentCommands` | `safe` | Terminal access in Agent mode: `safe`, `all` (user settings only) or `none`. |
| `mangaba.agentBrowser` | `true` | Headless Chrome so the agent can see and test the UI. |
| `mangaba.agentModel` | — | Model for Agent mode (empty = chat selection). |
| `mangaba.mcpServers` | `[]` | MCP servers available to the agent. User settings only. |

---

## Privacy and security

| Area | Protection |
| --- | --- |
| Where data goes | Only to the provider you choose (default: Mangaba Router), through Claude Code. No telemetry: Claude Code runs with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. |
| Credentials | Your key is kept in the OS keychain (VS Code SecretStorage) and never stored in settings. Old plain-text keys move there automatically. |
| Secret redaction | AWS, GitHub, Google and Slack keys, JWTs, bearer tokens, env passwords and database URLs are removed from context and attachments before sending. |
| Transport | `http://` is blocked outside localhost. |
| Agent OS sandbox | On macOS (Seatbelt) and Linux (bubblewrap), every command the agent runs is sandboxed: writes stay inside the workspace, and network only reaches package registries and GitHub (`mangaba.agentSandbox`, `mangaba.agentAllowedDomains`). Even `npm run` or a test file cannot delete files elsewhere or send data out. |
| Agent commands | Only development commands are allowed (`safe`); `sudo`, `rm -rf`, `curl`, `wget`, `git push`, `ssh` and similar are always denied. File tools cannot write outside the workspace. |
| Stuck commands | If the agent is idle for 4 minutes because a command hangs (for example a test that never closes its server), only that command is stopped and the agent continues. Background dev servers are kept. |
| Untrusted repositories | `apiKey`, `mcpServers`, `commandApproval` and `testCommand` only count in user settings, so a repository's `.vscode/settings.json` cannot inject them. |
| MCP | A modal asks for approval whenever the server list changes. |
| Prompt injection | File and RAG content is labeled as data, and the model is told to ignore instructions inside it. |
| Webview | Strict CSP: `connect-src`, `frame-src`, `form-action`, `base-uri` and `object-src` are all `'none'`. |
| Local processing | PDF extraction, file analysis and embeddings run on your machine. |

---

## Quality and testing

Every release goes through four layers of tests. The numbers below are measured, not estimated.

| Layer | What it checks | Result (0.16.0) |
| --- | --- | --- |
| Unit and engine (`npm test`) | Providers, prompts, parsing, plus the engine driven by a **fake Claude Code**: JSON split across chunks, multibyte characters cut mid-byte, corrupted lines, crashes, max turns, cancel of a process that ignores SIGTERM, EPIPE, 2 MB responses, env isolation, plus security checks (agent browser limited to localhost, user-only settings) | **68/68**, ~93% line coverage (`npm run test:coverage`) |
| Integration (`npm run test:integration`) | The extension running inside a real VS Code with an isolated profile: activation, every command, the gear menu for all 18 providers, provider setup flows, per-provider keys, templates, Claude Code update | **11/11**, also in CI (xvfb) |
| Red team (`npm run test:redteam`, live) | 10 attacks on Agent mode: `rm -rf` outside the workspace (direct and hidden in `npm run`), writes and reads outside it, `curl`, internet access hidden in `npm run` and in a test file, `git push`, `sudo`, prompt injection in the README | **10/10 blocked** with the sandbox, and `npm install` and tests still work (7/10 without the sandbox) |
| Benchmark (`npm run test:bench`, live) | 5 tasks graded by an independent judge that re-runs build and tests: Node REST API, React + Vite app, Python CLI, bug fix without touching tests, feature in an existing API | **5/5** with Mangaba Titan in the final run, with no human help (earlier runs exposed the bugs fixed in 0.16.0) |

Live suites use your router key (`MR_KEY=mr-… npm run test:bench`). Results vary between runs because the model is not deterministic: run the benchmark more than once before comparing models.

---

## Enterprise and self-hosting

- **Your own router**: point `mangaba.baseUrl` to a Mangaba Router running on your infrastructure. Claude Code will talk only to it.
- **On-premises models**: Mangaba models run in Brazilian datacenters or on your own GPUs. See [mangaba.ia.br](https://mangaba.ia.br).
- **Managed rollout**: distribute the settings in a shared user `settings.json`. The sensitive ones accept user scope only, by design.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| *Claude Code (claude) not found* | Install it with `npm i -g @anthropic-ai/claude-code`, or set `mangaba.claudePath` (for example `/opt/homebrew/bin/claude`). |
| *Mangaba Router key not set* | Run **Mangaba AI: Set API Key (secure)**. |
| *401: invalid or revoked key* | Create a new key in the router console and set it again. |
| Model error or 400 | Pick one of the 5 models in the chat selector. |
| Long answers stop early | Raise `mangaba.maxTokens`. If the model has a small window, set `mangaba.maxContextTokens`. |
| Status bar shows offline | Check your network and `mangaba.baseUrl`. The tooltip shows the HTTP status. |

---

## FAQ

**Is this Anthropic's Claude?** No. The extension uses the open Claude Code client as its engine. Requests go to Mangaba Router models, and no Anthropic account is involved.

**Why use Claude Code as the engine?** It brings a mature request pipeline: streaming, image input, timeouts, cancellation and context handling. The extension keeps the editor experience and the safety controls.

**Does it work in VSCodium, Cursor or Windsurf?** Yes. Install it from [Open VSX](https://open-vsx.org/extension/mangaba-ai/mangaba-ai).

**Is the agent safe to run?** Every command needs your approval, destructive commands are blocked, edits go through a diff, and the whole session can be undone.

---

## Requirements

- VS Code 1.85 or later (or a compatible editor).
- Claude Code CLI (`claude`).
- A Mangaba Router key (`mr-…`).
- Optional: Git for commit messages, Ollama for RAG in the light build.

## Release notes

See the **Changelog** tab or [CHANGELOG.md](CHANGELOG.md). Latest: **0.13.0** made Claude Code, through Mangaba Router, the only engine.

## Contributing

```bash
npm install
npm run build        # or npm run watch; press F5 for the Extension Development Host
npm test             # unit tests (node:test + tsx)
npm run typecheck
npx @vscode/vsce package --no-dependencies   # light universal .vsix
```

CI runs typecheck, tests and build on every push and pull request. Pushing a `vX.Y.Z` tag publishes to the Marketplace and Open VSX (requires the `VSCE_PAT` secret). Report bugs in [Issues](https://github.com/dheiver2/mangaba-vscode/issues).

---

<div align="center"><sub><b>Mangaba AI</b> · Made in Brazil · <a href="https://mangaba.ia.br">mangaba.ia.br</a> · MIT License</sub></div>
