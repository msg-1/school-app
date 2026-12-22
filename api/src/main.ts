import { createApp } from './app.js'

const port = Number(process.env.PORT ?? 3000)
await (await createApp()).listen(port)
console.log(`School app is running on port ${port}`)
