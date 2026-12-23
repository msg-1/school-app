import pg from 'pg'
import { hashPassword, temporaryPassword } from './common/passwords.js'

// Adds a platform owner, or gives one who forgot it, or lost the phone with the codes, a new password: npm run create-owner -w api -- you@example.com
const email = process.argv[2]?.trim().toLowerCase()
if (!email?.includes('@') || !process.env.OWNER_DATABASE_URL) throw new Error('Give an email address, and set OWNER_DATABASE_URL')
const c = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL })
await c.connect()
const password = temporaryPassword()
const { rowCount } = await c.query(
  `insert into users (email, password_hash, is_platform_owner) values ($1, $2, true)
   on conflict (email) do update set password_hash = excluded.password_hash, must_change_password = true, temporary_since = now(), totp_secret = null where users.is_platform_owner`, [email, await hashPassword(password)])
if (rowCount) await c.query('delete from sessions where user_id = (select id from users where email = $1)', [email])
await c.end()
console.log(!rowCount ? `${email} already belongs to someone at a school. Use another email.` : `Log in as ${email} with the temporary password ${password}. You will be asked to change it. Then turn on the second login step from your account menu.`)
