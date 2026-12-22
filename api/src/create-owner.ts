import pg from 'pg'
import { hashPassword, temporaryPassword } from './common/passwords.js'

// Adds the first login: npm run create-owner -w api -- you@example.com
const email = process.argv[2]?.trim().toLowerCase()
if (!email?.includes('@') || !process.env.OWNER_DATABASE_URL) throw new Error('Give an email address, and set OWNER_DATABASE_URL')
const c = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL })
await c.connect()
const password = temporaryPassword()
await c.query('insert into users (email, password_hash, is_platform_owner) values ($1, $2, true)', [email, await hashPassword(password)])
await c.end()
console.log(`Log in as ${email} with the temporary password ${password}. You will be asked to change it.`)
