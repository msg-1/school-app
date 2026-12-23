import { createApp } from './app.js'
import { Db } from './common/db.js'

const port = Number(process.env.PORT ?? 3000)
const app = await createApp()
// Better to stop here, with the reason, than to show pages that cannot load anything.
await app.get(Db).ready()
const server = await app.listen(port)
// Longer than the proxy keeps a quiet connection (90 seconds), so that it never sends a save on one that is just being closed here.
server.keepAliveTimeout = 100_000
console.log(`AdyaSetu is running on port ${port}`)
