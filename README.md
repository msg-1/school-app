# AdyaSetu

Runs a school's admissions, attendance, fees, teaching and buses. One install serves many schools, each with its data kept apart.

**Built so far (stages 2 to 6):** login, roles and permissions, school setup, sections, staff, holidays, school rules with history and undo, and the audit log. Students, admissions, alumni, student and staff attendance, timetable, diary, alerts, the parent portal, student logins and the picture guides. Fee structures, payments and receipts, discounts, fees due, accounts, salaries and moving students to the next year. Syllabus and question bank, online tests, exams, marks and report cards. Buses, routes, stops and bus fees, the driver’s screen, and live bus progress for parents.

**Next (stage 7):** launch: an outside security test, hosting and one trial school. Backups, HTTPS and the server setup are ready and tested. The full plan is in [docs/spec.md](docs/spec.md).

## Try it on your computer
You need Node 22 and Docker.

```sh
docker run -d --name school-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
docker exec school-db sh -c 'until pg_isready -q; do sleep 1; done; createdb -U postgres school'

cat > .env <<'END'
OWNER_DATABASE_URL=postgres://postgres:postgres@localhost:5432/school
APP_DB_PASSWORD=dev
DATABASE_URL=postgres://school_app:dev@localhost:5432/school
END

npm ci && npm run build
npm run migrate
npm run demo      # a made-up school; prints the logins
npm start         # http://localhost:3000
```
The `.env` file is read each time and never committed. After a restart of the computer: `docker start school-db`, then `npm start`.

The website with the picture guides, in English, Telugu and Hindi, is at http://localhost:3000/site/.

While changing screens, keep `npm start` running and use `npm run dev -w web` in a second terminal.

`npm run security` checks the packages and the code for known holes, secrets and unsafe patterns.

`npm test` creates its own database and removes it afterwards. Set `TEST_DATABASE_URL` if yours is not `postgres://postgres:postgres@localhost:5432/postgres`.

## The website and its guides
`site/` makes plain HTML files in `site/dist`. The app shows them at `/site/`, and they can also stand on any web host: build them with `APP_URL=https://app.example.com npm run build -w site`. The product’s name is in `site/config.mjs`. So are the phone number, email and address that visitors see: **the phone number and the address are placeholders until you change them**, and the build says so.

Contact us and Book a live demo are for visitors. On the guide pages, people who are logged in to the app do not see them. What visitors send is saved in this app's database, and the platform owner reads it under Enquiries. No email is sent. These two forms work only when the website is on the same address as the app, at `/site/`. The days and times for a demo are in `DEMO` in `api/src/enquiries/enquiries.ts`.

- `topics.mjs`: which topics each guide has, and what each number points at.
- `text/en.mjs`, `te.mjs`, `hi.mjs`: the words. All three must say the same things; the test checks it.
- `pictures.mjs`: photographs the running app with the made-up school. After a screen changes, start the app on a fresh demo and run `npm run pictures -w site`, or only some topics with `npm run pictures -w site -- fees receipt`. It needs Chrome.

## Run it on a server
You need a Linux server with Docker, and a domain whose DNS has an `A` record for the server (and no `AAAA` record: with IPv6, Docker hides who is calling, and the limits on wrong passwords would count everybody together).

```sh
cp .env.example .env      # fill in all four
docker compose --profile https up -d --build
docker compose run --rm create-owner you@example.com   # run it again if you forget the password or lose the phone
```
Open `https://your-domain`, log in, choose your password, and turn on the **second login step** from your account menu. Your login opens every school.

- Caddy gets the HTTPS certificate by itself, for free. If another HTTPS proxy already runs on the server, leave out `--profile https` and send it to `127.0.0.1:3000`. It must pass on the `Host` name and set `X-Forwarded-For`. Login works only over HTTPS.
- `https://your-domain/api/health` answers 200 while the app and its database work. Let a free uptime service ask it every few minutes, so that you hear of a stop before a school does.
- To update: `git pull`, take a backup, then the `up` line again.

### At home, without a domain
[Tailscale](https://tailscale.com) Funnel gives a free public HTTPS address. Your Tailscale account must allow Funnel.

In `.env`, put `COMPOSE_PROFILES=tailscale` and leave `DOMAIN` empty. Then:
```sh
docker compose up -d --build
docker compose logs tailscale | grep login.tailscale.com | tail -1   # open this link within a minute, and press Connect. Too late? Run it again
docker compose exec tailscale tailscale funnel status      # shows the public address
```
Leave out `--profile https` in all the other commands. Nothing has to be opened in the router. On the [Machines page](https://login.tailscale.com/admin/machines), open the menu of the new device and choose **Disable key expiry**, or the address stops after 180 days. The address stops for everyone when the server or its internet is off.

### Sample schools
Six made-up schools with about 2,500 students, on CBSE, ICSE and the State Board, to try everything before real people come. They can stand beside other schools, and take 10 to 30 minutes.
```sh
umask 077; docker compose run --rm sample | tee sample-logins.txt
```
It ends with a login for each kind of person and one new password for all of them. Do not give that password to testers: it opens all six schools. To remove a school, delete it as the platform owner in the app. On your own computer, use `npm run sample`.

### Backups
Every night at 2 an encrypted copy is saved in `backups/`, and the newest 30 are kept. A computer that was off at 2 makes its copy when it starts.

```sh
docker compose exec backup /backup.sh now       # a copy now
docker compose exec backup /backup.sh check     # restores the newest one beside the real database, and counts
docker compose logs backup                      # shows each copy, or BACKUP FAILED
```
**Two things only you can do.** Copy `backups/` to another place every day, because a fire, a theft or a deleted server takes the copies with it. And keep `BACKUP_PASSWORD` somewhere outside the server: without it nobody can open them. Run `check` once a month.

To put a copy back, also on a new server after the steps above:
```sh
docker compose stop app
docker compose exec backup /backup.sh restore /backups/school-20260101-020000.dump.enc
docker compose --profile https up -d
```
The database from before is kept under another name. It holds real data, so remove it once all is well.

`bash scripts/server-check.sh` tries all of this on an empty install. GitHub runs it after every push, and opens every page in Safari's engine at the size of an iPhone (`scripts/phone-check.mjs`).
