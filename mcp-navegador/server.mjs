#!/usr/bin/env node
// Servidor MCP (stdio, NDJSON) que controla um Chrome por depuração remota (CDP).
// Usado pelo agente do VS Code: configure em mangaba.mcpServers como
//   { "name": "navegador", "command": "node", "args": ["<caminho>/mcp-navegador/server.mjs"] }
// O Chrome é uma instância separada, com perfil próprio (não usa as suas sessões).
// Variáveis: MGB_CHROME (caminho do Chrome), MGB_PORTA (padrão 9333), MGB_PERFIL (pasta do perfil).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const PORTA = Number(process.env.MGB_PORTA || 9333);
const CHROME = process.env.MGB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PERFIL = process.env.MGB_PERFIL || join(homedir(), ".mangaba-navegador");
const HEADLESS = process.env.MGB_HEADLESS === "1"; // agente da extensão: sem janela
// MGB_HOSTS (lista separada por vírgula): se definido, a aba só acessa esses hosts
// (o agente da extensão restringe a localhost: o Chrome roda fora do sandbox).
const HOSTS = (process.env.MGB_HOSTS || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
const CDP_TIMEOUT = Number(process.env.MGB_CDP_TIMEOUT || 20000);
export function urlPermitida(url, hosts = HOSTS) {
  if (!hosts.length) return true;
  let u; try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol === "about:" && u.pathname === "blank") return true;
  if (u.protocol === "data:" || u.protocol === "blob:") return true;
  if (!["http:", "https:", "ws:", "wss:"].includes(u.protocol)) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return hosts.some((x) => { x = x.replace(/^\[|\]$/g, ""); return h === x || h.endsWith("." + x); });
}
let chromeProc = null; // Chrome que ESTE servidor abriu (encerrado ao sair, se headless)
const LOGS = []; // erros de console/exceções da página (ferramenta "console")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Chrome e CDP ----------
async function chromeOuvindo() {
  try { return (await fetch(`http://127.0.0.1:${PORTA}/json/version`)).ok; } catch { return false; }
}
// Vigia separado: se este servidor morrer por qualquer motivo (inclusive SIGKILL,
// que não dá para interceptar), fecha o Chrome headless que ele abriu.
function vigiar(chromePid) {
  const codigo = `const [s, c] = process.argv.slice(-2).map(Number);
const vivo = (p) => { try { process.kill(p, 0); return true } catch { return false } };
setInterval(() => {
  if (!vivo(c)) process.exit(0);
  if (vivo(s)) return;
  try { process.kill(-c, 'SIGTERM') } catch { try { process.kill(c, 'SIGTERM') } catch {} }
  setTimeout(() => { try { process.kill(-c, 'SIGKILL') } catch {} process.exit(0) }, 2000);
}, 1000);`;
  try {
    spawn(process.execPath, ["-e", codigo, String(process.pid), String(chromePid)], { detached: true, stdio: "ignore", env: process.env }).unref();
  } catch { /* sem vigia: ainda há o fim() */ }
}

async function garantirChrome() {
  if (await chromeOuvindo()) return;
  if (!existsSync(CHROME)) throw new Error(`Chrome não encontrado em ${CHROME} (defina MGB_CHROME)`);
  mkdirSync(PERFIL, { recursive: true });
  const args = [`--remote-debugging-port=${PORTA}`, `--user-data-dir=${PERFIL}`, "--no-first-run", "--lang=pt-BR"];
  if (HEADLESS) args.push("--headless=new", "--window-size=1280,800");
  const p = spawn(CHROME, [...args, "about:blank"], { stdio: "ignore", detached: true });
  p.unref();
  chromeProc = p;
  if (HEADLESS) vigiar(p.pid);
  for (let i = 0; i < 60; i++) { if (await chromeOuvindo()) return; await sleep(200); }
  throw new Error("o Chrome não abriu a porta de depuração");
}

let alvo = null; // { ws, pend, id, sessao }
async function conectar() {
  if (alvo?.ws?.readyState === 1) return alvo;
  await garantirChrome();
  let paginas = (await (await fetch(`http://127.0.0.1:${PORTA}/json/list`)).json()).filter((t) => t.type === "page");
  if (!paginas.length) paginas = [await (await fetch(`http://127.0.0.1:${PORTA}/json/new?about:blank`, { method: "PUT" })).json()];
  const ws = new WebSocket(paginas[0].webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("falha ao conectar no CDP")); });
  const pend = new Map();
  let id = 0;
  const falharTodos = (motivo) => { for (const [k, f] of pend) { f({ error: { message: motivo } }); pend.delete(k); } alvo = null; };
  ws.onclose = () => falharTodos("conexão com o navegador caiu");
  ws.onerror = () => falharTodos("erro na conexão com o navegador");
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return }
    // alert/confirm/beforeunload travariam o CDP: aceita sozinho e registra.
    if (d.method === "Page.javascriptDialogOpening") {
      LOGS.push("dialog (" + d.params?.type + "): " + (d.params?.message || "") + " — aceito automaticamente");
      ws.send(JSON.stringify({ id: ++id, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
      return
    }
    if (d.method === "Fetch.requestPaused") {
      const ok = urlPermitida(d.params?.request?.url);
      if (!ok) LOGS.push("bloqueado (fora dos hosts permitidos): " + d.params?.request?.url);
      ws.send(JSON.stringify({ id: ++id, method: ok ? "Fetch.continueRequest" : "Fetch.failRequest", params: ok ? { requestId: d.params.requestId } : { requestId: d.params.requestId, errorReason: "BlockedByClient" } }));
      return
    }
    if (d.method === "Runtime.exceptionThrown") LOGS.push("exception: " + (d.params?.exceptionDetails?.exception?.description || d.params?.exceptionDetails?.text || "?"))
    else if (d.method === "Runtime.consoleAPICalled" && ["error", "warning", "assert"].includes(d.params?.type))
      LOGS.push(d.params.type + ": " + (d.params.args || []).map((a) => a.value ?? a.description ?? "").join(" "))
    else if (d.method === "Log.entryAdded" && ["error", "warning"].includes(d.params?.entry?.level))
      LOGS.push(d.params.entry.level + ": " + d.params.entry.text + (d.params.entry.url ? " (" + d.params.entry.url + ")" : ""))
    if (LOGS.length > 200) LOGS.splice(0, LOGS.length - 200)
  };
  alvo = { ws, pend, id: () => ++id };
  try { await cdp("Runtime.enable"); await cdp("Log.enable"); await cdp("Page.enable"); } catch { /* opcional */ }
  if (HOSTS.length) await cdp("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  return alvo;
}
async function cdp(metodo, params = {}) {
  const a = await conectar();
  const id = a.id();
  const r = await new Promise((res) => {
    const t = setTimeout(() => { a.pend.delete(id); res({ error: { message: `${metodo}: sem resposta do navegador em ${CDP_TIMEOUT / 1000} s` } }); }, CDP_TIMEOUT);
    a.pend.set(id, (d) => { clearTimeout(t); res(d); });
    a.ws.send(JSON.stringify({ id, method: metodo, params }));
  });
  if (r.error) throw new Error(r.error.message);
  return r.result;
}
async function avaliar(expr) {
  const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "erro na página");
  return r.result.value;
}

// ---------- mapa da página (índices) ----------
const SNAPSHOT_JS = `(() => {
  const SEL = 'a[href],button,input,select,textarea,canvas[aria-label],[role="button"],[role="link"],[role="textbox"],[role="menuitem"],[role="combobox"],[contenteditable="true"]';
  const els = [...document.querySelectorAll(SEL)];
  const visiveis = [];
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.disabled) continue;
    visiveis.push(el);
    if (visiveis.length >= 180) break;
  }
  window.__mgbEls = visiveis;
  return visiveis.map((el, i) => {
    const r = el.getBoundingClientRect();
    const rotulo = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '';
    const texto = (el.innerText || el.value || rotulo || '').trim().slice(0, 80);
    return { i, tag: el.tagName.toLowerCase(), texto, rotulo, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
})()`;

async function centroDoElemento(i) {
  const pos = await avaliar(`(() => { const el = (window.__mgbEls || [])[${Number(i)}]; if (!el || !el.isConnected) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect();
    return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  if (!pos) throw new Error(`o elemento [${i}] não existe mais; faça snapshot de novo`);
  return pos;
}

async function clicarEm(x, y, contagem = 1) {
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  for (let k = 1; k <= contagem; k++) {
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: k });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: k });
  }
}

// ---------- teclas ----------
const TECLAS = { Enter: [13, "\r"], Tab: [9], Escape: [27], Backspace: [8], Delete: [46], Space: [32, " "], ArrowUp: [38], ArrowDown: [40], ArrowLeft: [37], ArrowRight: [39], PageUp: [33], PageDown: [34], Home: [36], End: [35] };
const MODIFICADORES = { alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, shift: 8 };
const COMANDOS = { a: "selectAll", c: "copy", x: "cut", v: "paste", z: "undo", y: "redo", b: "toggleBold", i: "toggleItalic", u: "toggleUnderline" };
async function pressionar(tecla) {
  const partes = String(tecla).split("+");
  const base = partes.pop();
  const mods = partes.reduce((m, p) => m | (MODIFICADORES[p.toLowerCase()] || 0), 0);
  const [codigo, texto] = TECLAS[base] || [base.length === 1 ? base.toUpperCase().charCodeAt(0) : 0, base.length === 1 && !mods ? base : undefined];
  const chave = base === "Space" ? " " : base.length === 1 ? (mods ? base.toLowerCase() : base) : base;
  const b = { key: chave, code: base, windowsVirtualKeyCode: codigo, nativeVirtualKeyCode: codigo, modifiers: mods };
  if ((mods & 6) && COMANDOS[chave]) b.commands = [COMANDOS[chave]];
  await cdp("Input.dispatchKeyEvent", { type: texto && !mods ? "keyDown" : "rawKeyDown", ...b, ...(texto && !mods ? { text: texto } : {}) });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...b });
}

async function esperarCarregar(ms = 8000) {
  const t0 = Date.now();
  await sleep(150);
  while (Date.now() - t0 < ms) {
    if ((await avaliar("document.readyState")) === "complete") return;
    await sleep(200);
  }
}

// ---------- ferramentas ----------
const FERRAMENTAS = {
  print: {
    descricao: "Capturar a tela atual da página (PNG) para ver o layout. Use depois de navegar.",
    campos: {},
    async run() {
      await conectar();
      const r = await cdp("Page.captureScreenshot", { format: "png" });
      return { image: r.data };
    },
  },
  console: {
    descricao: "Ler os erros e avisos de console/JavaScript da página desde a última leitura.",
    campos: {},
    async run() {
      await conectar();
      const out = LOGS.splice(0, LOGS.length);
      return out.length ? out.join("\n") : "sem erros no console";
    },
  },
  navegar: {
    descricao: "Abrir uma URL na aba do navegador.",
    campos: { url: "string" },
    async run({ url }) {
      if (!urlPermitida(url)) throw new Error(`URL bloqueada: só é permitido abrir ${HOSTS.join(", ")} (ex.: http://localhost:5173). Rode o app localmente e abra o endereço local.`);
      await conectar();
      await cdp("Page.enable");
      await cdp("Page.navigate", { url: String(url) });
      await esperarCarregar();
      return `abri ${url}`;
    },
  },
  snapshot: {
    descricao: "Listar os elementos clicáveis e campos da página, cada um com índice [N].",
    campos: {},
    async run() {
      await conectar();
      const itens = await avaliar(SNAPSHOT_JS);
      if (!itens.length) return "nenhum elemento interativo visível";
      return itens.map((e) => `[${e.i}] ${e.tag}${e.texto ? " \"" + e.texto + "\"" : ""}${e.rotulo && e.rotulo !== e.texto ? " (" + e.rotulo + ")" : ""}`).join("\n");
    },
  },
  clicar: {
    descricao: "Clicar no elemento de índice [N] (do snapshot). Com duplo=true, faz duplo clique.",
    campos: { i: "integer", duplo: "boolean" },
    async run({ i, duplo }) {
      await conectar();
      const [x, y] = await centroDoElemento(i);
      await clicarEm(x, y, duplo ? 2 : 1);
      await sleep(400);
      return `cliquei em [${i}]${duplo ? " (duplo)" : ""}`;
    },
  },
  clicar_xy: {
    descricao: "Clicar em um ponto da janela (x, y em pixels). Para canvas e áreas sem elemento no DOM.",
    campos: { x: "integer", y: "integer" },
    async run({ x, y }) {
      await conectar();
      await clicarEm(Math.round(+x), Math.round(+y));
      await sleep(400);
      return `cliquei no ponto ${x},${y}`;
    },
  },
  digitar: {
    descricao: "Clicar no campo [N] e digitar o texto nele.",
    campos: { i: "integer", texto: "string" },
    async run({ i, texto }) {
      await conectar();
      const [x, y] = await centroDoElemento(i);
      await clicarEm(x, y);
      await cdp("Input.insertText", { text: String(texto ?? "") });
      return `digitei no campo [${i}]`;
    },
  },
  tecla: {
    descricao: "Pressionar uma tecla. Aceita modificadores: 'ctrl+b', 'cmd+z', 'shift+Tab', 'Enter'.",
    campos: { tecla: "string" },
    async run({ tecla }) {
      await conectar();
      await pressionar(tecla || "Enter");
      await sleep(300);
      return `pressionei ${tecla}`;
    },
  },
  rolar: {
    descricao: "Rolar a página para 'baixo' ou 'cima'.",
    campos: { dir: "string" },
    async run({ dir }) {
      await conectar();
      await avaliar(`window.scrollBy({ top: ${dir === "cima" ? -600 : 600}, behavior: 'instant' })`);
      await sleep(300);
      return `rolei para ${dir || "baixo"}`;
    },
  },
  arrastar: {
    descricao: "Arrastar o elemento [N] em dx e dy pixels (mover cartões, redimensionar por alça).",
    campos: { i: "integer", dx: "integer", dy: "integer" },
    async run({ i, dx, dy }) {
      await conectar();
      const [x, y] = await centroDoElemento(i);
      const passos = 10;
      await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      for (let k = 1; k <= passos; k++) {
        await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + (dx * k) / passos, y: y + (dy * k) / passos, button: "left", buttons: 1 });
      }
      await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", clickCount: 1 });
      await sleep(300);
      return `arrastei [${i}] em ${dx},${dy}px`;
    },
  },
  ler: {
    descricao: "Ler o texto visível da página (até 6000 caracteres).",
    campos: {},
    async run() {
      await conectar();
      const t = await avaliar("(document.body?.innerText || '').slice(0, 6000)");
      return t || "(página sem texto)";
    },
  },
};

// ---------- protocolo MCP (stdio) ----------
function enviar(obj) { process.stdout.write(JSON.stringify(obj) + "\n"); }
function resposta(id, result) { enviar({ jsonrpc: "2.0", id, result }); }
function erro(id, mensagem) { enviar({ jsonrpc: "2.0", id, error: { code: -32000, message: mensagem } }); }

async function tratar(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") return resposta(id, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mangaba-navegador", version: "0.1.0" } });
  if (method === "notifications/initialized" || id === undefined && method) return;
  if (method === "tools/list") {
    return resposta(id, {
      tools: Object.entries(FERRAMENTAS).map(([name, f]) => ({
        name, description: f.descricao,
        inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(f.campos).map(([k, t]) => [k, { type: t === "integer" ? "integer" : t === "boolean" ? "boolean" : "string" }])) },
      })),
    });
  }
  if (method === "tools/call") {
    const f = FERRAMENTAS[params?.name];
    if (!f) return erro(id, `ferramenta desconhecida: ${params?.name}`);
    try {
      const texto = await f.run(params.arguments || {});
      if (texto && typeof texto === "object" && texto.image) return resposta(id, { content: [{ type: "image", data: texto.image, mimeType: "image/png" }] });
      return resposta(id, { content: [{ type: "text", text: String(texto) }] });
    } catch (e) {
      return resposta(id, { content: [{ type: "text", text: "Erro: " + e.message }], isError: true });
    }
  }
  if (id !== undefined) erro(id, `método não suportado: ${method}`);
}

const fim = () => {
  try { alvo?.ws?.close(); } catch { /* */ }
  if (HEADLESS && chromeProc) { try { process.kill(-chromeProc.pid); } catch { try { chromeProc.kill(); } catch { /* */ } } }
  process.exit(0);
};
process.stdin.on("end", fim);
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, fim);
createInterface({ input: process.stdin }).on("line", (linha) => {
  if (!linha.trim()) return;
  try { tratar(JSON.parse(linha)); } catch { /* linha inválida: ignora */ }
});
process.on("exit", () => { try { alvo?.ws?.close(); } catch { /* */ } });
