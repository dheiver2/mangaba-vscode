import { createServer } from 'node:http'
import { handle } from './src/app.js'

const port = Number(process.env.PORT || 3001)
createServer(handle).listen(port, () => console.log(`API on http://localhost:${port}`))
