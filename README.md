# School app

Runs a school's admissions, attendance, fees, teaching and buses. One install serves many schools, each with its data kept apart. The name is temporary.

**Built so far (stages 2 to 6):** login, roles and permissions, school setup, sections, staff, holidays, school rules with history and undo, and the audit log. Students, admissions, alumni, student and staff attendance, timetable, diary, alerts, the parent portal, student logins and the picture guides. Fee structures, payments and receipts, discounts, fees due, accounts, salaries and moving students to the next year. Syllabus and question bank, online tests, exams, marks and report cards. Buses, routes, stops and bus fees, the driver’s screen, and live bus progress for parents.

**Next (stage 7):** launch: security review, backups, hosting and one trial school. The full plan is in [docs/spec.md](docs/spec.md).

## Try it on your computer
You need Node 22 and Docker.

```sh
docker run -d --name school-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
docker exec school-db sh -c 'until pg_isready -q; do sleep 1; done; createdb -U postgres school'

export OWNER_DATABASE_URL=postgres://postgres:postgres@localhost:5432/school
export APP_DB_PASSWORD=dev
export DATABASE_URL=postgres://school_app:dev@localhost:5432/school

npm ci && npm run build
npm run migrate
npm run demo      # a made-up school; prints the logins
npm start         # http://localhost:3000
```

The website with the picture guides, in English, Telugu and Hindi, is at http://localhost:3000/site/.

While changing screens, keep `npm start` running and use `npm run dev -w web` in a second terminal.

`npm run security` checks the packages and the code for known holes, secrets and unsafe patterns.

`npm test` creates its own database and removes it afterwards. Set `TEST_DATABASE_URL` if yours is not `postgres://postgres:postgres@localhost:5432/postgres`.

## The website and its guides
`site/` makes plain HTML files in `site/dist`. The app shows them at `/site/`, and they can also stand on any web host: build them with `APP_URL=https://app.example.com npm run build -w site`. The product’s name is in `site/config.mjs`. So are the phone number, email and address that visitors see: **they are placeholders until you change them**, and the build says so.

Contact us and Book a live demo are for visitors. On the guide pages, people who are logged in to the app do not see them. What visitors send is saved in this app's database, and the platform owner reads it under Enquiries. No email is sent. These two forms work only when the website is on the same address as the app, at `/site/`. The days and times for a demo are in `DEMO` in `api/src/enquiries/enquiries.ts`.

- `topics.mjs`: which topics each guide has, and what each number points at.
- `text/en.mjs`, `te.mjs`, `hi.mjs`: the words. All three must say the same things; the test checks it.
- `pictures.mjs`: photographs the running app with the made-up school. After a screen changes, start the app on a fresh demo and run `npm run pictures -w site`, or only some topics with `npm run pictures -w site -- fees receipt`. It needs Chrome.

## Run it on a server
```sh
cp .env.example .env      # fill in both passwords
docker compose up -d --build
docker compose run --rm create-owner you@example.com   # run it again if you forget the password
```
The app listens on `127.0.0.1:3000`. Login works only over HTTPS, so put a proxy such as Caddy in front.

Before real student data goes in, set up daily backups and test restoring one, and limit login requests per address at the proxy.
