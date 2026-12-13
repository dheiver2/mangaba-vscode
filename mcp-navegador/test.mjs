// Teste de fumaça do servidor MCP do navegador: sobe o servidor, lista as ferramentas
// e executa um fluxo numa página local (snapshot, digitar, clicar, tecla, ler).
// Rodar com: node mcp-navegador/test.mjs  (precisa do Google Chrome instalado)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const aqui = dirname(fileURLToPath(import.meta.url));
const PAGINA = `<!doctype html><html lang="pt-br"><head><meta charset="utf-8"><title>teste</title></head><body>
<h1>Formulário</h1>
<input id="nome" aria-label="Nome" placeholder="Seu nome">
<button id="ok">Confirmar</button>
<p id="saida">aguardando</p>
<script>
document.getElementById('ok').onclick = () => { document.getElementById('saida').textContent = 'OK: ' + document.getElementById('nome').value; };
</script></body></html>`;

const srv = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(PAGINA); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${srv.address().port}/`;

const servidor = spawn(process.execPath, [join(aqui, "server.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
let buf = "";
const pend = new Map();
let nextId = 1;
servidor.stdout.on("data", (d) => {
  buf += d.toString();
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const linha = buf.slice(0, nl); buf = buf.slice(nl + 1);
    if (!linha.trim()) continue;
    const m = JSON.parse(linha);
    if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  }
});
const chamar = (method, params = {}) => new Promise((res) => {
  const id = nextId++;
  pend.set(id, res);
  servidor.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});
const ferramenta = async (name, args = {}) => {
  const r = await chamar("tools/call", { name, arguments: args });
  return { erro: !!r.result?.isError, texto: r.result?.content?.[0]?.text ?? r.error?.message ?? "" };
};

let falhas = 0;
const caso = async (nome, fn) => {
  try { await fn(); console.log("✔", nome); }
  catch (e) { falhas++; console.log("✖", nome, "—", String(e.message).slice(0, 300)); }
};

try {
  await caso("initialize e tools/list anunciam o conjunto de ferramentas", async () => {
    const init = await chamar("initialize", {});
    assert.equal(init.result.serverInfo.name, "mangaba-navegador");
    const lista = await chamar("tools/list");
    const nomes = lista.result.tools.map((t) => t.name);
    for (const n of ["navegar", "snapshot", "clicar", "clicar_xy", "digitar", "tecla", "rolar", "arrastar", "ler"]) assert.ok(nomes.includes(n), "falta " + n);
  });

  await caso("navegar abre a página local", async () => {
    const r = await ferramenta("navegar", { url });
    assert.equal(r.erro, false, r.texto);
  });

  await caso("snapshot lista o campo e o botão com índices", async () => {
    const r = await ferramenta("snapshot");
    assert.match(r.texto, /\[\d+\] input.*Nome/);
    assert.match(r.texto, /\[\d+\] button "Confirmar"/);
  });

  await caso("digitar no campo e clicar no botão produz o efeito na página", async () => {
    const s = (await ferramenta("snapshot")).texto;
    const campo = s.match(/\[(\d+)\] input/)[1];
    const botao = s.match(/\[(\d+)\] button "Confirmar"/)[1];
    const d = await ferramenta("digitar", { i: Number(campo), texto: "Ana" });
    assert.equal(d.erro, false, d.texto);
    const c = await ferramenta("clicar", { i: Number(botao) });
    assert.equal(c.erro, false, c.texto);
    const t = await ferramenta("ler");
    assert.match(t.texto, /OK: Ana/);
  });

  await caso("índice que sumiu devolve erro claro", async () => {
    const r = await ferramenta("clicar", { i: 99999 });
    assert.equal(r.erro, true);
    assert.match(r.texto, /faça snapshot de novo/);
  });

  await caso("tecla aceita modificador (ctrl+a) sem erro", async () => {
    const r = await ferramenta("tecla", { tecla: "ctrl+a" });
    assert.equal(r.erro, false, r.texto);
  });
} finally {
  servidor.kill();
  srv.close();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTodos os casos passaram");
process.exit(falhas ? 1 : 0);
