import { createApp } from './app.js'
import { Db } from './common/db.js'

const port = Number(process.env.PORT ?? 3000)
const app = await createApp()
// Better to stop here, with the reason, than to show pages that cannot load anything.
await app.get(Db).ready()
await app.listen(port)
console.log(`School app is running on port ${port}`)
