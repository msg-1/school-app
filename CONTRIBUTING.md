# AdyaSetu

Web app that runs a school: admissions, attendance, fees, teaching and buses. Many schools share one install.
The design is in `docs/spec.md`. Read the section for the module you are changing before you start.

## Layout
- `api/`: NestJS server. One folder per module in `api/src/`, plus `common/` for shared code.
- `api/migrations/`: numbered SQL files. Never edit one that has been released; add the next number.
- `web/`: React screens. One file per screen in `web/src/pages/`. The menu and its groups are in `web/src/App.tsx`. The tour that points at parts of the page is `web/src/Tour.tsx`. It opens by itself once for each person.
- `site/`: the website with the picture guides, in English, Telugu and Hindi. When a screen changes, update its topic in `site/topics.mjs` and in all three files of `site/text/`, then run `npm run pictures -w site -- <topic>` on a fresh demo. Never write the numbers into a picture; they are placed over it. Anything meant only for visitors (contact, demo booking) has the class `public`, so logged-in people do not see it on the guide pages.
- `web/public/`: the AdyaSetu logo, its icons, and `manifest.webmanifest`, which lets a phone add the app to its home screen (`web/src/OnPhone.tsx`, `site/install.html`). The website copies them from here.
- `web/src/theme.ts`: every page icon (Lucide), its colour, and the fonts. Pages show one with `<PageIcon path="/students" />`. The shades of the school colour are at the top of `web/src/style.css`. Keep it soft: large areas stay white or nearly white, a chosen item gets a pale fill, and only the main button is filled. Writing stays dark, never in the school colour, and uses only the `--t-…` sizes.

## Rules that must hold
- **Every route has one access rule** (`@Needs`, `@AdminOnly`, `@LoggedIn`, `@PlatformOwner`, `@ParentOnly`, `@ParentOrStudent`, `@Public`). A route with none is refused.
- **The `admin` role is shown as "Head".** A school has one, and `takeOver` in `staff/staff.service.ts` moves it.
- **Access for one person** (`staff_access`) adds `admin` to `ctx.roles` for a time and sets `ctx.standsIn`. Anything that gives access or changes the head must refuse `standsIn`; `@AdminOnly` already does.
- **"View" can come with "own"**: `ctx.owns` lists the areas where one of the person's roles covers their own records. Check it, and not only `ctx.access`, before refusing a change.
- **`"own"` access must be filtered** by `ctx.staffId` in the service.
- **Family routes (`/my/...`) check the child** through `forChild` in `parents/parents.ts`. A student sees only themselves, and never fees, leave, admission details or notes meant for the parent alone (`for_student` in the diary). A teacher who is not the class teacher does not see what the parent and the school write, unless it was shown to them (`for_teachers`, `OPEN` in `diary/diary.ts`).
- **Private student fields** (`private` in `students/fields.ts`: caste, religion, government IDs) go only to admins (with whoever has the head's access for a time) and the platform owner who opened the school. Parents can fill them in, and then see only that they are saved, because office staff can reset a parent's password.
- **Personal details of a student** (phone, address, admission details) go to the office and the class teacher, not to someone who only teaches a subject there (`KNOWS` in `students.repository.ts`).
- **A document in the diary** (`diary_files`) follows the rule of its message. Ask for it through the conversation it is in. Its kind comes from its content (`kindOf` in `diary/files.ts`).
- **All queries go through `db.tx(ctx, ...)`**, which limits them to one school. Never open another connection.
- **The platform owner opens one school at a time** (`session_context`), with the head's access. Never let them read several schools in one query, and keep their name in the audit log.
- **Deleting people, diary messages or a school** is for the platform owner alone, through the functions in migration 012. A new table with a `student_id` or `school_id` is cleared by them without more work. One that points to `staff` needs a line in `delete_staff`.
- **New tables with a `school_id`** get row security, and foreign keys that include `school_id`. The isolation test must cover them.
- **Where a student sits today** is `SITS` in `students.repository.ts`. The open enrolment (`to_date is null`) may be a later section or next year; only fees, promotion and section changes use it.
- **A new `security definer` function** ends with `set search_path = public, pg_temp`. A test refuses it otherwise.
- **Every change writes an audit row in the same transaction.** Never put passwords or tokens in it.
- Money is whole paise in `bigint` columns, never a decimal. Payments are reversed, never edited or deleted, and the database refuses anything else. They go only with a deleted student (when all are cancelled) or school. Lock the student (`FeesRepository.lock`) before changing their money.
- Anything that changes a fee structure, a section, an admission or a bus stop calls `FeesRepository.turn` first in its transaction, so that two changes at once cannot miss each other.
- What is charged for a fee is worked out in `fees/plan.ts`, without the database, and tested alone in `plan.test.ts`. Change the rules there, never in SQL.
- What a student owes comes only from the `fee_balances` view. After changing a fee structure or a student's section, call `FeesRepository.sync`.
- A bus's position is compared with its next stops and never saved.
- Parents and students never get the right answers of a test before its last day is over (`childTest` in `learning/tests.ts`).
- A published report card is a fixed copy in `report_cards.data`. Marks are locked until an admin takes it back.
- Dates are `'YYYY-MM-DD'` text. "Today" is India's date: use `TODAY` from `common/db.ts`.
- Test and demo data is made up. In the demo everyone is named after their work (Principal, Teacher One, Student 001), because its pictures are on the public website. Never commit real student data, passwords or keys.

## Where to look when something is wrong
| Problem | File |
| --- | --- |
| Someone sees too much or too little | `common/permissions.ts`, `common/guard.ts` |
| A form is rejected | the module's `*.controller.ts` (schemas) |
| A rule or total is wrong | the module's `*.service.ts` |
| A student is charged too much or too little | `fees/plan.ts`; for the bus `WANTED_BUS` in `fees/fees.repository.ts` |
| A grade, percentage, rank or pass is wrong | `exams/marks.ts`; the rules of a board in `academics/templates.ts` and `settings/registry.ts` |
| A stop is marked wrongly, or an arrival time is off | `transport/run.ts` |
| Data is missing or slow | the module's `*.repository.ts` |
Every error shows a request ID. Search the server log and the `audit_log` table for it. Failures are also on the platform owner's page Problems (`platform/problems.ts`, `web/src/Crash.tsx`). An expected refusal must be an `AppError`, or it counts as a failure. Never put what someone typed into the message of another error.

## Logins
Wrong passwords are counted in `login_attempts` (per name and address, and per name) and, in memory, per address (`common/limits.ts`). The platform owner can add a second step (`common/totp.ts`); a code works once. `req.ip` is right only behind one of our own proxies (`trust proxy` in `app.ts`). A temporary password works for 30 days.

## A new ready-made board
Find the board's own regulations first, and note them in `docs/spec.md`. Add its name to `BOARDS` and its classes to `TEMPLATES` in `api/src/academics/templates.ts`. School settings shows it.

## A new school rule
Add one entry to `api/src/settings/registry.ts`. School settings, history and undo pick it up.

## Commands
`npm run build`, `npm test` (needs PostgreSQL, see `README.md`), `npm run security` (looks for harmful packages, secrets and unsafe code), `npm run migrate`, `npm run demo` (only into an empty database), `npm run sample` (six large made-up schools, `api/src/sample.ts`; its password is never in the code)

Write interface text in plain, short sentences that a school clerk understands.
