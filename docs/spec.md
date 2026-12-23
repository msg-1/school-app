# AdyaSetu build spec

Dec 22, 2026 · @K Mahesh Shiva Goud

One web app runs a school’s admissions, attendance, fees, teaching and buses, with a separate view for each of six roles. Seven features go beyond the usual school software at launch.

## Scope

Version 1 covers the screens below, seven additions, and a small platform panel for adding schools. The name, logo, visual design and code are our own.

**Added for launch**

- **Exams and report cards:** offline exam marks, grades and printable PDFs
- **Fee receipts:** numbered PDFs, corrected by reversal and never deleted
- **Excel import and export:** students, staff and fee reports
- **Audit log:** who changed fees, marks, attendance or roles, and when
- **Alerts:** absence, fee due and bus delay, inside the app first

* **School settings:** school policies changed on screen, with no code
* **Government student IDs:** PEN and APAAR fields, and an export for UDISE+ entry. Schools [register each student in UDISE+ to get a PEN, which the APAAR ID needs](https://school.careers360.com/articles/udise-plus-student-module-2026-27)

**After launch:** online UPI payment, SMS or WhatsApp alerts, TC, bonafide and ID card PDFs, admission enquiries, Telugu and Hindi.

## Roles and permissions

The server checks every permission; hiding a menu item is never the only protection. A staff member can hold several roles and gets the combined access.

| Area | Admin / Head | Teacher | Accountant | Transport manager | Driver / attendant | Parent |
| --- | --- | --- | --- | --- | --- | --- |
| School setup, staff, roles | Edit | No | No | No | No | No |
| Batches | Edit | Own batches | View | No | No | No |
| Students, admissions | Edit | Own batches | View | Names and stops | Riders on own bus | Own child; submits missing details |
| Student attendance | Any date | Own batches, today only | No | No | On-leave badge | View own child; sends leave notice |
| Staff attendance | Edit | No | View | No | No | No |
| Timetable | Edit | Own schedule | No | No | No | View own child |
| Diary | All | Own batches | No | No | No | Own child; can reply |
| Syllabus, tests, marks | Edit | Own subjects | No | No | No | Takes tests; sees results |
| Fee structures, payments, accounts | Edit | No | Edit | No | No | View own fees and receipts |
| Transport setup | Edit | No | No | Edit | No | No |
| Running a bus trip | Yes | No | No | View | Own bus | View own child’s bus |
| Holidays | Edit | View | View | View | View | View |
| Audit log | View | No | Fee entries | No | No | No |

**Students** can have their own login too. It opens their own timetable, attendance, diary, tests, report cards, bus and holidays. It never shows fees, leave notices, admission details, the driver’s phone number, or what the parent and the school write to each other. `@ParentOnly` routes are for parents, and `@ParentOrStudent` for both.

A separate platform owner adds schools and their head, and can give a head who forgot it a new temporary password. On the page Passwords, the owner can do the same for any one login, found by its exact phone, email or name. It is for people no school may reset, such as a parent with children in two schools. Such a school sends a request instead: when several schools ask for the same person, the owner sees one. After it is allowed, the first school to reset it within 3 days gets the new password, and the others are told. The page shows the schools and roles of the login, but no names. The audit log of each school shows that. 

The platform owner has full control: the page Schools shows the details of every school, and Open school gives them the access of its head in that school, private details included, until they choose Leave school. They work in one school at a time, and the database shows them that one alone. Everything they do, and each time they open a school, is in the school’s audit log under “Platform owner”. The money rules hold for them too: a payment is cancelled, never edited.

They can pause a school, with a reason such as a missing payment. Its people are stopped at once and its records stay. Only its head is told that the payment is missing. Start school again opens it.

Only the platform owner can delete for good, and must type the name first. A student loses everything stored about them, their alerts and their details in the audit log included. Entries about a whole class, such as attendance and marks, can still hold the name. It is possible only after each of their payments is cancelled, so that no money disappears from Accounts unseen. A staff member is removed from their sections, subjects and buses, and what they did stays: salaries become ordinary expenses. The head cannot be deleted before someone else is the head. A diary message leaves the diary and the alerts, and the audit log keeps its text. A school can be deleted only when it is paused, and then every row goes, its audit log too; `deleted_schools` keeps its name, who did it and when. A login that no school uses any more loses its phone, email and password. This is done by functions in migration 012, because the app itself has no right to delete those rows.

A school has one head, who can see and change everything (the `admin` role in the code). Making someone else the head takes the role from the one before, who must keep another role.

## Screens

Items marked **(G)** still need their exact behaviour confirmed with a real school. Items marked **(New)** are the additions.

### Account and dashboard

- Log in with email or phone; change password; log out
- The app makes every first password. It is shown once to the person who adds or resets the login, who passes it on. Nothing is sent by email or SMS. Only a hash is stored, so nobody can look a password up later
- “Forgot your password?” on the login page sends an alert inside the app, never an email or SMS. For staff and parents it goes to the head, for a student to the class teacher and the parent, for a login used at two schools to both heads, who then ask the platform owner, and for a head to the platform owner. The page answers the same whether or not the login exists
- Temporary passwords must be changed at first login (G)
- A student logs in with a name made from the school’s short code and the admission number, such as YSN-ADM-0001. It stays the same when either changes later
- The office, or the class teacher for their own section, makes student logins: for one student, for a whole section, or while admitting. They can reset or turn one off. A parent can reset their own child’s password, but not make a login
- Dashboard with setup progress, next-step suggestions, quick actions and school counts (counts: G)
- A website with picture guides for each role, in English, Telugu and Hindi. The app opens it at the current screen

### Batches

- Name, class teacher, and current or future year
- Class with its level and other names, such as Pre-Primary, LKG, PP1. It decides the subjects, the syllabus, the timetable choices and the next class
- Fee items, a teacher per subject, electives, student list, change batch, batch diary
- Bulk admit with name and admission number (G)
- Year-end promotion and closing (G)

### Students, admissions and alumni

- Search, sort, pages and a filter for pending reviews
- Admission form: name, phone, admission number and joining date required; parent, personal and previous-school details optional
- Fill the form by voice
- Profile, admission details, batch, login reset, fees and diary for each student
- Parent login created on admission (G)
- QR code or link, valid 48 hours, for parents to update details; the school accepts or rejects
- Exit with date, TC number and reason (G); alumni archive
- Excel import and export (New)

### Attendance

- Roll call with everyone present by default, and more than one session a day
- Monthly grid with holidays, Sundays, joining and leaving dates, and substitute teacher
- Daily summary for all batches, linking to each register
- Parent leave notices pre-fill the roll call (G)
- Staff attendance: present, half day, absent or leave, with remarks and mark-all buttons

### Timetable and diary

- One grid per day for all sections. Periods, times, breaks and subjects are edited in the grid and saved together. A day can be copied to others
- A red box where a teacher is in two sections at once, and a row with the teachers who are free (New)
- View-only weeks by section and by teacher, ready to print
- Announcements to the school or a section. Parents and students read them and cannot write there
- A note about one student goes to the parent alone, unless the box “Show it to the student too” is ticked. A student’s message is always shown to the parent. A school can stop students from writing (School settings, Diary)
- A private conversation between one family and the school, which either side can start. The class teacher and the office read all of it. The other teachers of the section see only their own notes, what the student writes or sees too, and the messages the class teacher or the office shows them. The parent sees when a message was shown
- The school can send up to three documents with a message: PDF, photo, Word, Excel or PowerPoint, up to 5 MB each. What a file is comes from its content, not its name. Photos are made smaller on the phone first, which also removes where they were taken. Whoever can read the message can open its documents, and they go when it is deleted. They are kept in the database, 1 GB for a school (`api/src/diary/files.ts`)
- Alerts for absence, fees due and bus delay (New)

### Fees and accounts

- Current balance: everything received, less expenses and salaries, up to today
- Every payment ever received, with search and what each one paid for
- Monthly opening, received, expenses, salaries and closing
- Who has been paid for a month, and who has not (New)
- Receive payment, add expense, pay salary with last month’s attendance shown
- Payslip for each month: earnings, deductions and net pay. The parts are optional and must add up to what was paid. Staff open their own under My payslips, and the accounts staff open anyone’s. The app does not work out PF, ESI or tax
- Tabs for all, received, expenses, salaries and waived
- Fee structure per batch; student discounts
- Numbered PDF receipts (New)

### Syllabus, tests and report cards

- Chapters and multiple-choice questions with marks
- Tests built from the question bank with a last date (G); automatic scoring
- Submitted and not-submitted lists, class average, each student’s answers
- Exam marks, grades and report card PDFs (New)

### Transport

- Four tabs: routes with their stops and fees, vehicles, students, and one-day changes
- Vehicle: capacity, driver, attendant, and when insurance, fitness and pollution papers end (New)
- Student: both ways, pickup only or drop only, from a start date. The drop stop can differ from the pickup stop, even on another route
- One-day changes for the morning, the evening or both: substitute bus or crew, delay, cancellation and a reason
- GPS ready mark once the place of every stop is known. The driver’s phone is the GPS, so a bus needs no device
- A route is a round trip or runs one way only, shown by two arrows or one
- Stop: name, monthly and one-way fee, pickup and drop time, latitude and longitude, and a radius that overrides the school’s setting
- Each tab adds and changes its records in a box above the list, with a pencil and a bin beside each row
- Driver screen: choose morning or evening, start trip, call school
- First run saves each stop’s GPS and time; later runs mark stops automatically (G)
- On-leave badge, missed student, call parent, end trip (G)

### Parent portal (G)

- Switch between children under one login
- Live bus progress and arrival estimate without a map; call driver or school
- Attendance calendar and leave notices that can be cancelled
- Timetable, tests, fees, receipts, diary, holidays and missing admission details

### School setup

- School settings: details, preferences (months of the year, highest discount, active policy), boards and streams, academic years. The page lists every heading on the left and opens only the chosen one. The rest are the [school rules](#school-rules)
- Academic structure: every board, class, subject and section in one place, with search, expand and collapse, and links to add each
- Classes and subjects: a class is saved together with its subjects
- Boards, classes and subjects, with ready-made sets for CBSE, ICSE and State Board (Telangana and Andhra Pradesh), and custom ones. One school can run several. A class name that is already taken gets its board after it, such as Class 1 (ICSE)
- Academic structure tree, holidays, staff records and password reset
- Audit log (New)

## Business rules

### Fees

- Every payment is allocated to named fee items. The default is oldest due first, and the accountant can change it before saving.
- An item never receives more than its due amount, so tuition money cannot settle an exam fee.
- Payments, waivers and expenses are never edited or deleted. A mistake is corrected with a linked reversal.
- Discounts cannot exceed the maximum percentage in the school’s settings.
- Bus fee = the stop’s fee × the months from the start month to the end of the academic year. Pickup-only and drop-only use the one-way fee. Each month is its own due, so it is paid, discounted and reported like any other fee.
- When a stop changes during a month, that month keeps the earlier stop’s fee. A new fee for a stop applies from the current month, and paid months never change.
- A waiver reduces the due amount but does not change the cash balance.
- Saving the same payment twice, such as after a slow connection, records it once.

### Screens

- Two bars stay in view. The top one has the school’s name, the guide, alerts and the person logged in. The one below has the page’s name and its buttons.
- Anything that opens something has an underlined name, an arrow or a button border.
- Choices in a list, such as subject teachers and electives, are kept only when Save is pressed.
- The diary is a chat that opens in place of the section or student.
- The structure is always board or stream, then class with its subjects, then section for one year. Lists of sections, classes, fees, students and subjects stand under these names as headings.
- Beside every search box is a button for the order: by class under headings, by name from A to Z or Z to A, and others where they help.
- The first row of a list adds a new one.
- Every page with records has the same three parts: the menu, the list with search and filters, and the chosen record. Only marks, receipts, report cards and moving to the next year open as a full page, since they need the width or are printed.
- Nothing opens by itself. A student’s fees or details show only after the student is chosen.
- Every form has Cancel.
- A form for part of a record opens as one more column on the right. A phone shows one part at a time.
- A page with unsaved changes asks before it is left.
- A tour (`web/src/Tour.tsx`) dims the page and explains one part at a time: the menu and each of its groups, the dashboard, alerts, the guide and the account. It is made from the person’s own menu. It opens by itself once for each person, on whatever device they use first (`users.tour_seen`), and after that only from the yellow icon on top.
- The website (`site/`) is separate from the app: Home, About, Guide and one guide for each role. Each guide is a handbook: what to do first, then its topics. Each topic says why it is needed, where it is in the menu, and its numbered steps. Selecting a step marks its place. The words are formal and simple. Each topic has numbered steps, and the same numbers point at the place in a picture of the real screen, for a computer and for a phone. Button names stay in English in every language, because the app is in English.
- Nobody has to report a failure. Every request that fails on our side, and every page that stops working in a browser, is written to `problems` by itself, and the platform owner sees it on the page Problems with a count beside the menu. The same failure is one entry, with how often, how many people and which schools, until it is marked as fixed. Only the kind of error is kept: quoted values, long numbers and IDs are left out, because they can be personal. Marking it as fixed can send an alert to everyone it happened to. Staff can also write from their name at the top right, Report a problem, about what the app cannot notice, such as a wrong total; the answer comes to their alerts. Parents and students ask their school. If the database or the server itself is down, nothing can be recorded here, so an outside check is needed at launch.
- Visitors of the website can write to us (Contact us) or book a live demo: a date, a time, their details. Each demo time can be booked once, and a cancelled one is free again. The `enquiries` table belongs to no school. Anyone may add to it, and only the platform owner can read, change or delete it, on the Enquiries page. It has no audit rows, because those belong to a school; each enquiry keeps who handled it and when. One phone number can send 5 a day, and everyone together 300. A hidden box catches programs that fill in forms.
- On the guide pages, someone who is logged in does not see Contact us and Book a live demo. Home and About show them to everyone. The app leaves a mark in the browser at login and removes it at logout; `site/who.js` reads it before the page is drawn. In `site/build.mjs`, everything meant only for visitors has the class `public`.
- The dashboard shows a box with what to set up next, or where to start, that can be closed, then quick actions for every page the person can use.
- Attendance marks use a colour and a letter together, so they also read in print and without colour.

### Attendance

- A day shows as a holiday only if it is in the holiday list. An unmarked school day shows “Not taken”.
- A student present in any session counts as present for that day.
- Staff are marked P, H, A or L. On a holiday nobody is marked unless they came.
- Teachers mark today only. The head can correct past dates, and each correction is logged.
- A day that is made a holiday after attendance was taken no longer counts. Its marks are kept, and count again when the holiday is removed.
- Someone already placed in another section or in next year stays in today’s section, for their teacher, diary, timetable and tests, until that day comes.
- Days before joining or after leaving show “Not enrolled”.

### Batches and year end

- Two batches cannot share the same name, class and academic year.
- A board that is unticked keeps its sections until the end of this year. No section can be made under it for a later year.
- A class page that is out of date never drops a subject someone else has just added.
- Each due must be collected, waived or carried forward before a student is promoted.
- **The yearly review.** From 45 days before the year ends, the dashboard asks for it. One button copies the sections and teachers to the next year. Everyone is then placed in the next class, same section, and the office changes only the exceptions: repeats, changes section, leaves, or not decided yet. A class can also be mixed evenly. Class 10 is left undecided when several streams follow (`promotion/next.ts`).
- A student marked as leaving stays a student until the next year is started. Their exit is recorded then. The year cannot start while someone is undecided, nor before the current year has ended. Until then everything for it can be prepared, and it is stored under the next year: sections, fees, new admissions and who moves where.
- A closed batch is read-only.
- **Personal details.** A teacher who only teaches a subject in a section sees who is in it: name, admission number and section. The phone, address, birth date, parents and other admission details, and the downloaded list, are for the class teacher and the office (`KNOWS` in `students.repository.ts`).
- A student with dues cannot exit.
- A past student’s details and TC number can still be edited, and they can use the self-update QR code. Their last day changes only by bringing them back and recording the exit again.
- A corrected joining date moves the first day in the section, and the fees with it.
- A move planned for a later day can be changed or taken back. Electives are kept.
- When a past student is brought back, the parent login follows the phone number saved at that time.

### Transport

- The app warns when a bus reaches capacity.
- Adding, moving or deleting a stop clears that route’s timings but keeps saved GPS points.
- Evening order is the morning order reversed.
- An override ends by itself after its date.
- A route cannot drop a way that students still use.
- A student with two stops pays the dearer of the two monthly fees.
- Papers that end within 30 days, or have ended, are marked on the vehicle.
- Tracking works while the driver keeps the page open and the phone unlocked.
- Only the next two stops can be marked by the phone, so a bus passing near a later stop does not jump ahead. A stop that was missed shows as passed.
- A trip that ends within 10 minutes with no stop marked was started by mistake: it leaves no trace. When the office cancels a trip on the road, it ends, and the driver’s page says why.
- When a driver marks a stop, every earlier stop that was not marked shows as passed. Undo takes back all of it.
- A substitute vehicle without its own driver or attendant keeps the usual ones of the route.
- The transport manager sets up routes and watches trips. Only the bus’s own crew, or an admin, can run one.
- A driver or attendant cannot be switched off while they are on a bus.

## School rules

These are in School settings, under Rules and Who can do what. The head opens them, and can let another role see or change the rules. Only the head changes what each role can do.

**Access for one person** is for a vice principal, or for a teacher who takes over while the head is away. The head finds one staff member and gives either full access, which is the head’s own, or another level on single pages in place of what the role gives, more or less. Both can start later, end at a day and time, or last until the head stops them. The database compares the times on every request, so access ends by itself and at once. Nobody shares a password: people keep their own login, and the audit log shows their own name. Alerts meant for the head reach them too. Someone standing in cannot give access or make it longer, change what roles can do, change who is the head, reset the head’s password or change their own roles, so a time that is given always ends.

The year months and the highest discount are in School preferences.

### Exam rules of each board
The pass mark of a board is shown when it is added, and the school can change it there at any time. The order is: the subject's own, then the board's, then the usual one from School settings, Exams.

Ready-made subjects carry the rules of their board (`academics/templates.ts`), and `judge` in `exams/marks.ts` applies them. A school can change each one under Classes and subjects. Checked in December 2026 against these papers. **Look at them again each year.**

| Classes | Rule | From |
|---|---|---|
| CBSE 9 | Three languages. Third language, Art, Physical Education and Vocational as a grade only. 33% in theory and in internal | [Circular Acad-70/2026](https://cbseacademic.nic.in/web_material/Circulars/2026/70_Circular_2026.pdf), [Secondary Curriculum 2026-27](https://cbseacademic.nic.in/web_material/CurriculumMain27/SecPart1/Curriculum_SecP1_2026-27.pdf) |
| CBSE 10 | 33%, theory and internal together. 2026-27 keeps the earlier subjects; **from 2027-28 it follows Class 9, so its subject list must change** | The same circular |
| CBSE 11, 12 | A subject with a practical is 70 + 30, and both must be passed | Syllabus of each subject |
| ICSE 9, 10 | 33%. English, History, Civics and Geography, and Science are one subject each. Five subjects with English are enough. Group III is 50 + 50 | [ICSE Regulations 2027](https://cisce.org/wp-content/uploads/2025/03/1.-Regulations.pdf) |
| ISC 11, 12 | 35%. Five subjects with English | [ISC Regulations 2027](https://cisce.org/wp-content/uploads/2025/02/1.-ISC-Regulations.pdf) |
| SSC 10 | 35% in the written paper, 20% in the second language, no lowest mark for internals | Telangana memo of March 2026 |
| Intermediate | 35%. A from 75, B from 60, C from 50, D from 35 | Telangana results of 2026 |

Not done by the app: a CBSE skill subject that replaces a failed one, grade 1 to 9 of ICSE and ISC, the new marks of Telangana's Intermediate from 2026-27, and the other bands of Andhra Pradesh. Below Class 9 the school sets its own exams, so no rules are filled in.

A school admin can change any school policy from a settings screen, without a code change. Boards and governments change their rules too: Telangana announced a new Class 10 marks scheme, then [put it on hold two months into the year](https://telanganatoday.com/telangana-government-takes-u-turn-on-ssc-exams-scheme).

### What an admin can change

| Area | Settings | Starting value |
| --- | --- | --- |
| Modules | Hide transport, tests, exams, diary and others. Only the platform owner can give a school more of them | What the platform owner ticked |
| Roles | What each role can view or edit | The permissions table above |
| Admission form | Show, hide or require each field; add custom fields; number format | Name, phone, admission number and joining date required |
| Class structure | Boards, streams, classes, sections, subjects, academic year months | CBSE, ICSE and State Board sets, June to April |
| Fee items | Names, amounts, one-time or repeating, refundable | Tuition, admission, exam |
| Instalments | Yearly, term, quarterly, monthly or custom due dates | Set by school level, below |
| Late fee | None, fixed, per day or per month; grace days; maximum | None |
| Discounts | Sibling, staff child, early payment, scholarship, RTE seat; maximum; who approves | 20% maximum, admin approves |
| Bus fee | Full month, half month or by day when joining mid-month | Full month |
| Attendance | Sessions per day, half-day rule, how late a teacher can correct, low-attendance warning | One session; same day only; warn below 75% |
| Exams | Exam names, weightage, theory and internal marks, pass marks | 80 theory, 20 internal; pass mark follows the chosen board |
| Exam rules of each board | Pass mark, grade names and mark ranges, separately for CBSE and own boards, ICSE, ISC, State Board and Intermediate. A subject can have its own pass mark | A1 to E in bands of 10 marks; pass mark 33 for CBSE and ICSE, 35 for the others; Intermediate A to D; SSC Hindi 20 |
| Report cards | Sections shown, remarks, signatures, logo | Standard layout |
| Messages | Wording, timing and who receives each alert | Absence, fee due, bus delay |
| Colours and style | School colour, icons, side menu, letters and text size. Writing is always dark, never in the school colour. Six fixed text sizes. The colours, icons and fonts themselves are in `web/src/theme.ts`. Logo and receipt header later | Soft blue, soft icons, white menu, Lexend |

### Starting packs

The platform owner picks a pack when adding a school, and ticks the features the school gets (`schools.features`). The pack only suggests them. The owner can change them at any time on the page Schools. A school sees nothing of a feature it does not have: no page, rule, permission or role. Its records are kept. The admin can hide a feature but not add one, and can change everything else in the pack. The packs are a working judgement, to be adjusted with the trial school.

| Setting | Small school | Mid-size school | Large school |
| --- | --- | --- | --- |
| Modules on | Students, attendance, fees, diary | Adds timetable, exams, transport | All |
| Instalments | Monthly | Term | Quarterly |
| Staff roles | Admin and teacher | Adds accountant and transport manager | All, with custom permissions |
| Approvals | Admin alone | Admin approves discounts and waivers | Two people for waivers and refunds |
| Admission form | Four required fields | Adds parent and government IDs | Full form with custom fields |

Small schools need flexible instalments most. Budget schools in Bengaluru have offered [three, five and monthly instalments](https://www.educationworld.in/bengaluru-budget-private-schools-to-offer-flexible-fee-payment-models), plus discounts for siblings and early payment.

### How settings stay safe

- Every change records who made it, when, and the old value, and can be undone.
- Fee, grade and attendance rules take effect from a chosen date. Past receipts and report cards never change.
- A fee is never charged twice in a year. Every charge remembers which part of the year’s fee it was: 6,000 of 24,000 is a quarter of the year. When the fee is renamed, split in another way or changes with the section, the parts already charged stay covered, and only the rest of the year is charged. The rules are in `api/src/fees/plan.ts`.
- When only the price of later instalments changes, the paid ones keep their old amount.
- A fee paid once a year in the earlier section covers the same fee in the new section, also when the new one is dearer. The office adds the difference by hand if it wants it.
- What was due before a student came to a section stays owed, also when they go back to an earlier section or come back to the school.
- After a receipt or a reduction is cancelled, the student follows the fee structure again. A late fee that only that receipt paid is dropped with it.
- Whether a late joiner pays for the whole year is settled when they join. A later change of the setting is for those who join after it.
- After students are moved to next year, changes to this year’s fees no longer reach them.
- A receipt number is never given twice. A student whose payment was cancelled in a later month cannot be deleted, because both months’ accounts need it.
- Someone who joins after the report cards are out can still get marks and a card. The head can also take back the card of one student alone.
- Saving marks changes only the students that were touched. A student who moved keeps the card of their old section, and its marks stay locked.
- Only the head can change or reset the login of someone who has the head’s access for a time.
- A person with several roles keeps the rights of each: a class teacher who is also the accountant still manages their own section.
- A phone number that nobody uses any more gets a new password when a new family or staff member is given it, so the old owner cannot get in.
- A page that shows one school cannot save in another one that was opened in a second window.
- A save whose answer was lost can be sent again: the same save counts once.
- Parents see only that caste, religion and government IDs are saved, not what was saved.
- Attendance rules follow the day: a new weekly day off leaves past weeks as they were.
- When too many people wait for the same record, or the database restarts, people see “busy, try again” and nothing is half saved.
- Before saving, the screen shows what will be affected, such as “42 students, new total ₹11,20,000”.
- Values are checked, so exam weightages must add up to 100% and grade ranges cannot overlap.
- Every setting has a working default, so a school can start without opening the screen.

### What stays fixed

These are not settings, because changing them could lose money or expose children’s data:

- Keeping each school’s data separate
- The audit log, and the rule that payments are reversed and never deleted
- Password and login security
- Who can see caste, religion and government IDs
- Limiting bus tracking to school trips

A new kind of feature, such as a hostel or library module, still needs code. Settings change how existing features behave.

## Data model

Every table except schools, users and sessions carries a school ID, and the database itself blocks one school from reading another’s rows.

| Group | Main tables |
| --- | --- |
| Access | schools, users, sessions, staff, staff\_roles, guardians, guardian\_students |
| Academics | academic\_years, courses (with other names, the ready-made one it came from, and the last year it runs), standards, subjects, batches, batch\_subjects (with teacher), holidays |
| Students | students, admission\_details, enrolments (student, batch, from, to), student\_electives, profile\_updates, exits |
| Attendance | attendance\_sessions, attendance\_marks, leave\_notices, staff\_attendance |
| Timetable and diary | periods, timetable\_slots, diary\_messages, notifications |
| Money | fee\_items, fee\_instalments, fee\_item\_students, student\_fees, payments, payment\_allocations, fee\_reductions (discounts and waivers), expenses (and salaries). Reversals are marked on the entry itself |
| Learning | chapters, questions, tests, test\_questions, submissions, exams, exam\_marks, report\_cards |
| Transport | vehicles, routes, stops, riders (student, stop, drop stop, from, to), rides (a view with one row for each way), route\_days (one-day changes for each way), trips, trip\_stops, trip\_missed. Each month of bus use is a row in student\_fees |
| Records | audit\_log, files, import\_jobs, settings, role\_permissions, custom\_fields, custom\_field\_values, message\_templates |

- Money is stored as whole paise, never as decimals.
- An enrolment has a start and end date, so changing batch keeps the old history.
- Parents are separate from students, so one login can cover several children. A student’s own login is `students.user_id`.
- Only the last four Aadhaar digits are stored.

**Login and dues**

- A login belongs to a person, not a school. A parent with children in two schools signs in once and picks the school; platform owners are marked on their login.
- `student_fees` stores the amount charged. The amount still due is always calculated from discounts, waivers, payments and reversals, so it cannot drift.
- A fee charge comes from either a batch fee item or a month of bus use.

## Architecture

Version 1 is a modular monolith: one server app whose modules can later move out one at a time.

| Part | Choice | Reason |
| --- | --- | --- |
| Front end | React, TypeScript, Vite | Fast build; one codebase for phone and desktop |
| Back end | Node, TypeScript, NestJS | Clear module structure that a new developer can follow |
| Database | PostgreSQL | Safe transactions for fees; strong links between records |
| Background jobs | A queue stored in PostgreSQL | No extra service to run at first |
| Files | S3-compatible storage | The same code works at home and in the cloud |
| Packaging | Docker | Runs the same everywhere |
| Python | Not used yet | Added only if a feature needs it |

**Rules that keep it easy to split**

- A module reads another module’s data only through that module’s service, never its tables.
- Business rules live in services; controllers only receive and validate requests.
- The server keeps no user state in memory, so more copies can run side by side.
- One repository holds the front end, back end, shared types and a `docs/` folder of decisions.

**Follow-up work and live updates**

- Receipt and alert jobs are queued in the same database save as the payment, so a crash cannot lose them.
- The driver’s phone sends its position about every 10 seconds. The server compares it with the next stops and does not save it. Parents’ screens refresh at the same pace. No separate live server is needed at first.

## Low-level design

Every module uses the same five kinds of class, so a fault is looked for in the same place each time.

| Class | Its only job | Where to look when |
| --- | --- | --- |
| Guard | Checks login, role, school and record ownership | Someone sees too much or too little |
| Controller | Receives the request and validates input | A form is rejected |
| Service | Applies the business rules | A total, status or rule is wrong |
| Repository | The only class that reads or writes the module’s tables | Data is missing or slow |
| Event listener | Does follow-up work such as receipts and alerts | A PDF or alert did not arrive |

**Tracing a problem**

- Every request gets an ID that appears in the error message, the server log and the audit log.
- Errors carry a fixed code, such as `FEE_OVERPAID` or `BATCH_CLOSED`, plus a plain sentence for the user.
- Database changes are made only through numbered migration files kept in the repository.

**Main API routes**

| Area | Routes |
| --- | --- |
| Access | `POST /auth/login`, `POST /auth/logout`, `POST /auth/change-password` |
| Students | `GET, POST /students`, `POST /students/bulk`, `POST /students/:id/exit`, `POST /profile-updates/:id/approve` |
| Batches | `GET, POST /batches`, `POST /batches/:id/promotions`, `POST /batches/:id/close` |
| Attendance | `POST /batches/:id/attendance`, `GET /attendance/summary`, `POST /leave-notices` |
| Money | `GET /students/:id/fees`, `POST /payments`, `POST /payments/:id/reverse`, `POST /expenses`, `GET /accounts/:month` |
| Tests | `POST /tests`, `POST /tests/:id/submissions`, `GET /tests/:id/results` |
| Transport | `POST /trips`, `POST /trips/:id/position`, `POST /trips/:id/stops/:stopId`, `POST /trips/:id/end`, `GET /trips`, `GET /my/:child/bus`, `GET /transport`, `PUT /transport/students/:id` |

## On a phone
There is no app in the Play Store or the App Store. People add the web app to their home screen, and it opens full screen from its own icon.

- `/site/install.html`, in three languages, shows a QR code on a computer (it can be printed) and the steps on a phone. The code holds the address that the page was opened from, so it is right on any server.
- On Android, Chrome gives a button that adds it. Apple allows no such button, so an iPhone gets four steps.
- It is offered where it is needed: on the login page, in a bar on phones until it is closed, in the text that goes with a temporary password, and always in the account menu. Not in the side menu, which is for daily work.
- It needs HTTPS. Nothing is stored for use without a network: marks and money must never be shown from an old copy.

## Security and privacy

The app holds children’s records, so these rules apply to every feature from stage 2.

- Every request is checked for login, role, school, and ownership of the record.
- Passwords are stored as Argon2 hashes. Repeated failed logins are slowed down, per name and per internet address, and a reset ends all open sessions. A temporary password works for 30 days. A login ends 7 days after the person last used the app. The platform owner’s login ends 7 days after it began, because it opens every school.
- The platform owner, who can open every school, can add a second login step: a code from an authenticator app.
- Login uses secure cookies that page scripts cannot read.
- All input is validated on the server, and file uploads are limited by type and size.
- Parent update links are random, expire after 48 hours, and show only the fields that need filling.
- A bus’s live position is never saved or shown. Parents of that route see which stops it has reached, and only during a trip.
- Caste and religion are optional and visible only to admins and the child’s own parents.
- Backups run every night and are encrypted. Restoring one is tried after every change to the code.
- Passwords and keys stay out of the repository, and logs contain no personal details.
- Test data is made up; no real student record is used.
- A lawyer reviews consent, retention and deletion for children’s data before launch.

* **Not built yet:** parent consent is recorded with its date and purpose, and can be withdrawn. The wording must come from the lawyer first.
* Bus tracking runs only during trips. India’s data protection rules allow [school transport to track children for safety during travel to and from school](https://www.dpdpa.com/schedule/schedule4.html).

## Build stages

Each stage ends with a working version to try, and the next one starts only when its check passes.

| Stage | What is built | Check before moving on |
| --- | --- | --- |
| 1. Spec | This document and the whiteboard | Spec approved |
| 2. Foundation | Login, roles, platform admin, school setup, classes, batches, staff, admin settings, audit log | One school cannot reach another’s data; every role is tested against every area |
| 3. Daily use | Students, admissions, import, attendance, leave, timetable, diary, alerts, parent portal | A full school day runs from roll call to parent view on a phone |
| 4. Money | Fee structures, payments, receipts, discounts, accounts, salaries, promotion, exit | Balances match a hand-worked example to the paisa; a double click records one payment |
| 5. Learning | Syllabus, question bank, tests, exams, report cards | Scores and grades match hand-marked samples |
| 6. Transport | Routes, vehicles, assignments, overrides, driver screen, live bus | A real drive on Android and iPhone marks stops correctly |
| 7. Launch | Security review, load test, restore test, cloud hosting, one trial school | The trial school runs without a serious fault |

Fees, permissions and attendance get automated tests, and every change must pass them before it is merged.

## Open questions

Every policy question now has a default that the school can change in School settings. Nothing here blocks stage 2.

| Question | Decision |
| --- | --- |
| Bus fee when joining mid-month | Setting; starts as full month |
| Half-day rule | Setting; starts as present in some of the day’s sessions but not all |
| Grading scale | Setting per class group; starts as A1 to E |
| Extra access for teachers and accountants | Setting per role; starts with least access |
| Fees after a mid-year batch change | Payments stay with the student; an admin confirms the new total |

**Still to confirm**

- [x] What is the product called? **AdyaSetu** (chosen on 23 December 2026). The repository is still called school-app.
- [ ] Do the teacher, accountant, transport, driver and parent screens match how staff really work? The trial school will confirm it.
- [ ] Do the starting packs suit real schools? The trial school in stage 7 will show this.
