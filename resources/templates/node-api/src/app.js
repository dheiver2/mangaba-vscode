// Router minimal sem dependências: rotas -> handlers que devolvem { status, body }.
const routes = {
  'GET /health': () => ({ status: 200, body: { ok: true } }),
}

export async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const key = `${req.method} ${url.pathname}`
  const route = routes[key]
  let body = ''
  for await (const chunk of req) body += chunk
  const input = body ? safeJson(body) : undefined
  const out = route ? await route({ url, input }) : { status: 404, body: { error: 'not found' } }
  res.writeHead(out.status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(out.body))
}

function safeJson(s) {
  try { return JSON.parse(s) } catch { return undefined }
}
