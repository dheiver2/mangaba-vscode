# Project memory

- **Stack:** Node.js 20+, native `http` (no dependencies), ES modules, `node:test`.
- **Run:** `npm start` (http://localhost:3001) · dev with reload: `npm run dev`.
- **Check:** `npm test`.
- **Structure:** `server.js` (listen), `src/app.js` (routes table + handler), `test/` (tests).
- **Conventions:** add routes to the `routes` table as `'METHOD /path': ({ url, input }) => ({ status, body })`.

## Decisions
- (add important decisions here)
