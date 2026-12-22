/**
 * The guides: which topics each role gets, which screen each topic shows, and what each step points at.
 * The words are in `text/`, one file for each language. After changing a screen of the app, run `npm run pictures -w site`.
 */
export const GUIDES = {
  head: { icon: 'School', topics: ['login', 'home', 'boards', 'classes', 'years', 'staff', 'staff-password', 'sections', 'subject-teachers', 'admit', 'admit-many', 'students', 'qr', 'review', 'attendance', 'attendance-summary', 'staff-attendance', 'timetable', 'diary', 'tests', 'exam-add', 'reports', 'accounts', 'fees', 'buses', 'holidays', 'exit', 'promote', 'rules', 'access', 'style', 'password'] },
  teacher: { icon: 'GraduationCap', topics: ['login', 'my-sections', 'attendance', 'leave', 'attendance-summary', 'my-timetable', 'diary', 'syllabus', 'create-test', 'tests', 'marks', 'remarks', 'password'] },
  accountant: { icon: 'Banknote', topics: ['login', 'accounts', 'receive', 'receipt', 'discount', 'remind', 'expense', 'salary', 'fees', 'password'] },
  transport: { icon: 'Route', topics: ['login', 'vehicles', 'routes', 'riders', 'one-day', 'buses', 'password'] },
  driver: { icon: 'Bus', topics: ['login', 'trip-start', 'trip-first', 'trip-daily', 'trip-missed', 'trip-end', 'password'] },
  parent: { icon: 'UsersRound', topics: ['login', 'child', 'child-bus', 'child-attendance', 'child-leave', 'child-diary', 'child-timetable', 'child-tests', 'child-reports', 'child-fees', 'child-details', 'password'] },
}

const [HEAD, TEACHER, CLASS_TEACHER, ACCOUNTANT, TRANSPORT, DRIVER, PARENT] = ['admin@demo.test', 'farida@demo.test', 'kavya@demo.test', 'harpreet@demo.test', 'naveen@demo.test', 'ismail@demo.test', '80000 10001']
// What a step points at. Each takes the page and gives the element.
const b = (name) => (p) => p.locator('main, dialog, .top').getByRole('button', { name, exact: typeof name === 'string' }).first()
const l = (label) => (p) => p.getByLabel(label, { exact: typeof label === 'string' }).first()
/** Finds a part of the page. The second one is for a phone, where the page looks different. */
const c = (css, phone) => Object.assign((p) => p.locator(css).first(), { phone })
const box = (label) => (p) => p.locator('.field').filter({ has: p.getByLabel(label, { exact: typeof label === 'string' }) }).first()
const menu = (path) => Object.assign((p) => p.locator(`#menu a[href="${path}"]`), { menu: true })
const row = (n = 0) => (p) => p.locator('.people > a:not(.add-row), .people > .row > a').nth(n)
const panel = (name) => (p) => p.locator('.panel > summary').filter({ hasText: name }).first()
const part = (heading) => (p) => p.locator('main section').filter({ has: p.getByRole('heading', { name: heading, exact: typeof heading === 'string' }) }).last()
/** Opens a record of a list, the way a person does. */
const first = (path, n = 0) => async (p) => { await p.goto(path); await row(n)(p).click(); await p.locator('.pane').waitFor() }
const open = (name) => async (p) => { await panel(name)(p).click(); await p.waitForTimeout(300) }

/**
 * `page` is the page of the app this topic is about: the Guide button opens the topic of the page someone is on.
 * Each view is one picture: `do` gets the screen ready, `at` says what each step points at, `list` is the page to
 * photograph first on a phone, where a list and what it opens do not fit side by side.
 */
export const TOPICS = {
  login: { icon: 'KeyRound', views: [{ as: null, w: 900, h: 560, at: { 1: box('Phone or email'), 2: box('Password'), 3: b('Log in') } }] },
  home: { page: '/', icon: 'House', views: [{ as: HEAD, go: '/', at: { 1: c('#menu', '.menu-button'), 2: c('.stats'), 3: c('.tour-button'), 4: c('.top > .help', '.top .me') } }] },
  boards: { page: '/school', icon: 'Network', views: [{ as: HEAD, go: '/school/boards', h: 1240, do: [async (p) => { await p.locator('.courses input:not(:checked)').first().check() }], at: { 1: c('.tabs'), 2: c('.courses li:has(input:checked)'), 3: c('.save-bar .main'), 4: c('.add-own') } }] },
  classes: { page: '/classes', icon: 'BookOpen', views: [{ as: HEAD, do: [first('/classes', 3)], list: '/classes', h: 980, at: { 1: row(3), 2: box('Class or grade'), 3: c('.subject-rows li'), 4: b('Save class') } }] },
  years: { page: '/school', icon: 'SlidersHorizontal', views: [{ as: HEAD, go: '/school/preferences', do: [async (p) => { await p.getByLabel('Highest discount allowed (%)').fill('25') }], at: { 1: box('Year starts from'), 2: box('Highest discount allowed (%)'), 3: b('Save preferences') } }] },
  staff: { page: '/staff', icon: 'Users', views: [{ as: HEAD, go: '/staff/new', list: '/staff', h: 900, at: { 1: c('.add-row'), 2: box('Phone'), 3: (p) => p.locator('fieldset').filter({ hasText: 'Accountant' }).last(), 4: b('Add staff') } }] },
  'staff-password': { page: '/staff', icon: 'KeyRound', views: [{ as: HEAD, do: [first('/staff')], list: '/staff', h: 900, at: { 1: row(), 2: b('Reset password') } }] },
  sections: { page: '/sections', icon: 'ClipboardList', views: [{ as: HEAD, go: '/sections/new', list: '/sections', at: { 1: c('.add-row'), 2: box(/Class or grade/), 3: box('Section name'), 4: b('Add section') } }] },
  'subject-teachers': { page: '/sections', icon: 'UserCheck', views: [{ as: HEAD, do: [first('/sections'), open('Subjects and teachers'), async (p) => { await p.getByLabel('Teacher for Numbers and Thinking').selectOption({ index: 1 }) }], list: '/sections', h: 1060, at: { 1: row(), 2: panel('Subjects and teachers'), 3: l('Teacher for Numbers and Thinking'), 4: c('.save-bar .main') } }] },
  admit: { page: '/admissions', icon: 'UserPlus', views: [{ as: HEAD, go: '/admissions', h: 920, at: { 1: c('.tabs'), 2: box('First name *'), 3: (p) => p.locator('summary').filter({ hasText: 'Add optional details' }), 4: b('Admit student') } }] },
  'admit-many': { page: '/admissions', icon: 'UsersRound', views: [{ as: HEAD, go: '/admissions', do: [(p) => b('A whole class')(p).click()], at: { 1: b('A whole class'), 2: box('Section'), 3: l(/Copy the rows from Excel/), 4: b('Admit students') } }] },
  students: { page: '/students', icon: 'UsersRound', views: [{ as: HEAD, do: [first('/students', 1)], list: '/students', at: { 1: c('.people .search'), 2: row(1), 3: panel('Student profile'), 4: panel('Fees and payments') } }] },
  qr: { page: '/students', icon: 'QrCode', views: [{ as: HEAD, do: [first('/students', 2), open('Self-update'), async (p) => { await b('Make QR code')(p).click(); await p.locator('dialog').getByRole('button', { name: 'Make QR code' }).click(); await p.locator('.qr').waitFor() }], at: { 1: c('.qr'), 2: c('.link') } }] },
  review: { page: '/students', icon: 'ClipboardCheck', views: [{ as: HEAD, do: [first('/students')], list: '/students', at: { 1: c('.waiting'), 2: part('Details to review'), 3: b('Accept') } }] },
  attendance: { page: '/attendance', icon: 'CalendarCheck', views: [
    { as: HEAD, go: '/attendance', at: { 1: l('Section'), 2: b(/Take today/) } },
    { as: HEAD, go: '/attendance', do: [async (p) => { await b(/Take today/)(p).click(); await p.locator('.roll button').nth(2).click() }], at: { 3: (p) => p.locator('.roll button').nth(2), 4: b('Save attendance') } },
  ] },
  'attendance-summary': { page: '/attendance-summary', icon: 'ScrollText', views: [{ as: HEAD, go: '/attendance-summary', h: 900, at: { 1: l('Day'), 2: c('.summary tbody tr'), 3: c('.summary tfoot tr') } }] },
  'staff-attendance': { page: '/staff-attendance', icon: 'UserCheck', views: [{ as: HEAD, go: '/staff-attendance', at: { 1: l('Day'), 2: c('.staff-day .letters'), 3: b('All present'), 4: b('Save attendance') } }] },
  timetable: { page: '/timetable', icon: 'CalendarRange', views: [{ as: HEAD, go: '/timetable', do: [async (p) => { await p.getByLabel('LKG A, Period 1').selectOption({ index: 1 }) }], at: { 1: (p) => p.locator('.tabs').nth(1), 2: l('Name of period 1'), 3: l('LKG A, Period 1'), 4: c('.save-bar .main') } }] },
  diary: { page: '/diary', icon: 'MessageSquare', views: [{ as: TEACHER, do: [async (p) => { await p.goto('/diary'); await p.locator('.people a').first().click(); await p.locator('.chat').waitFor() }], list: '/diary', at: { 1: c('.people a'), 2: c('.chat textarea'), 3: b('Send to section') } }] },
  tests: { page: '/tests', icon: 'FilePenLine', views: [{ as: TEACHER, do: [first('/tests')], list: '/tests', at: { 1: c('.people .tabs'), 2: row(), 3: part('Done') } }] },
  'exam-add': { page: '/exams', icon: 'Award', views: [{ as: HEAD, go: '/exams/new', list: '/exams', h: 900, at: { 1: c('.add-row'), 2: box('Name'), 3: box(/Share of the year/), 4: b('Add exam') } }] },
  reports: { page: '/exams', icon: 'ScrollText', views: [{ as: HEAD, go: '/reports', do: [async (p) => { await p.getByLabel('Section', { exact: true }).selectOption({ label: 'UKG A' }); await p.waitForTimeout(500) }], at: { 1: l('Section'), 2: b('See card'), 3: b('Publish'), 4: (p) => p.getByRole('link', { name: 'Print all' }) } }] },
  accounts: { page: '/accounts', icon: 'Banknote', views: [{ as: ACCOUNTANT, go: '/accounts', at: { 1: c('.balance b'), 2: c('.balance .actions'), 3: c('.sums'), 4: c('.filters .tabs') } }] },
  fees: { page: '/fees', icon: 'ReceiptIndianRupee', views: [
    { as: ACCOUNTANT, do: [first('/fees', 3)], list: '/fees', at: { 1: row(3), 2: b('Add fee') } },
    { as: ACCOUNTANT, do: [first('/fees', 3), async (p) => { await b('Add fee')(p).click(); await p.locator('.side').waitFor() }], w: 1440, at: { 3: (p) => p.locator('.side .field').first(), 4: (p) => p.locator('.side').getByRole('button', { name: 'Add fee' }) } },
  ] },
  buses: { page: '/bus', where: ['Finance and transport', 'Buses today'], icon: 'Bus', views: [{ as: TRANSPORT, do: [first('/bus', 1)], list: '/bus', at: { 1: row(1), 2: part('Morning') } }] },
  holidays: { page: '/holidays', icon: 'CalendarDays', views: [{ as: HEAD, go: '/holidays', at: { 1: c('.entry .pair'), 2: b('Add holiday'), 3: b('Edit Sankranti') } }] },
  exit: { page: '/alumni', icon: 'LogOut', views: [
    { as: HEAD, do: [first('/students', 4), open('Exit student')], h: 980, at: { 1: b('Record exit') } },
    { as: HEAD, do: [first('/students', 4), open('Exit student'), async (p) => { await b('Record exit')(p).click(); await p.locator('.side').waitFor() }], w: 1440, at: { 2: (p) => p.locator('.side form'), 3: (p) => p.locator('.side').getByRole('button', { name: 'Record exit' }) } },
  ] },
  promote: { page: '/sections', icon: 'ArrowUpRight', last: true, views: [{ as: HEAD, go: '/promote', do: [async (p) => { await p.getByLabel('Section', { exact: true }).selectOption({ index: 3 }); await p.waitForTimeout(600) }], h: 1040, at: { 1: l('Section'), 2: (p) => p.locator('main select').nth(1), 3: (p) => p.locator('main .main').last() } }] },
  rules: { page: '/school', icon: 'Settings', views: [{ as: HEAD, go: '/school/fees', list: '/school', do: [async (p) => { await p.locator('.setting select').first().selectOption({ index: 0 }) }], h: 900, at: { 1: (p) => p.locator('.people a[href="/school/fees"]'), 2: c('.setting select'), 3: c('.apply .main'), 4: (p) => p.getByRole('button', { name: 'See past changes' }).first() } }] },
  access: { page: '/school', icon: 'ShieldCheck', views: [{ as: HEAD, go: '/school/access', at: { 1: c('.tabs'), 2: c('.roles select') } }] },
  style: { page: '/school', icon: 'Palette', views: [{ as: HEAD, go: '/school/colours-and-style', h: 1000, do: [async (p) => { await p.locator('.colours input').nth(3).check() }], at: { 1: c('.colours'), 2: c('.apply .main'), 3: c('.looks') } }] },
  password: { page: '/password', icon: 'KeyRound', views: [{ as: TEACHER, go: '/password', h: 620, at: { 1: box('Current password'), 2: box('New password'), 3: b('Change password') } }] },

  'my-sections': { page: '/sections', icon: 'ClipboardList', views: [{ as: TEACHER, do: [first('/sections'), open('Students')], list: '/sections', at: { 1: row(), 2: panel('Subjects and teachers'), 3: panel('Students') } }] },
  leave: { page: '/attendance', icon: 'CalendarX', views: [{ as: TEACHER, go: '/attendance', do: [(p) => b(/Take today/)(p).click()], at: { 1: (p) => p.locator('.roll li').first(), 2: b('Save attendance') } }] },
  'my-timetable': { page: '/timetable', icon: 'CalendarRange', views: [{ as: TEACHER, go: '/timetable', at: { 1: c('.week tr.now'), 2: b('Print') } }] },
  syllabus: { page: '/syllabus', icon: 'BookMarked', views: [{ as: TEACHER, do: [first('/syllabus')], list: '/syllabus', at: { 1: row(), 2: b('Add chapter'), 3: b('Add question'), 4: b('Paste from Excel') } }] },
  'create-test': { page: '/tests', icon: 'FilePlus', views: [{ as: TEACHER, go: '/tests/new', do: [async (p) => { await p.locator('.pane').getByLabel('Subject', { exact: true }).selectOption({ index: 1 }); await p.getByLabel('Name of the test').fill('Counting test'); for (const q of await p.locator('.pane .choose input').all()) await q.check() }], list: '/tests', h: 960, at: { 1: c('.add-row'), 2: (p) => p.locator('.pane .field').first(), 3: c('.pane .choose'), 4: b(/^Give test/) } }] },
  marks: { page: '/exams', icon: 'Award', views: [{ as: CLASS_TEACHER, do: [first('/exams'), async (p) => { await p.locator('.pane a[href*="papers"]').last().click(); await p.locator('.marks').waitFor(); await p.locator('.marks input').first().fill('61') }], at: { 1: c('.marks input'), 2: c('.marks select'), 3: b(/^Save/) } }] },
  remarks: { page: '/exams', icon: 'MessageSquare', views: [{ as: CLASS_TEACHER, go: '/reports', do: [async (p) => { await p.getByLabel('Section', { exact: true }).selectOption({ label: 'UKG A' }); await p.waitForTimeout(500) }], at: { 1: l('Section'), 2: b('Add remark'), 3: b('See card') } }] },

  receive: { page: '/fees-due', icon: 'HandCoins', views: [{ as: ACCOUNTANT, do: [first('/fees-due', 1)], list: '/fees-due', h: 1040, at: { 1: row(1), 2: box('Amount received (₹)'), 3: box('Paid by'), 4: (p) => p.locator('form').getByRole('button', { name: 'Receive payment' }) } }] },
  receipt: { page: '/accounts', icon: 'ReceiptText', views: [{ as: HEAD, do: [async (p) => { await p.goto('/accounts'); await p.getByRole('button', { name: /^Receipt \d/ }).first().click(); await p.locator('.receipt').waitFor() }], h: 900, at: { 1: c('.receipt'), 2: b('Print or save as PDF'), 3: b('Cancel this receipt') } }] },
  discount: { page: '/fees-due', icon: 'Percent', views: [{ as: HEAD, do: [first('/fees-due', 1), (p) => b('Discount or waive')(p).click()], h: 900, at: { 1: (p) => p.locator('dialog .tabs'), 2: (p) => p.locator('dialog label').filter({ hasText: 'Tuition' }).first(), 3: (p) => p.locator('dialog .field').last(), 4: b('Give discount') } }] },
  remind: { page: '/fees-due', icon: 'BellRing', views: [{ as: ACCOUNTANT, go: '/fees-due', at: { 1: l('Show'), 2: l('Section'), 3: b('Remind parents') } }] },
  expense: { page: '/accounts', icon: 'Wallet', views: [
    { as: ACCOUNTANT, go: '/accounts', at: { 1: b('Add expense') } },
    { as: ACCOUNTANT, go: '/accounts', w: 1440, do: [async (p) => { await b('Add expense')(p).click(); await p.locator('.side').waitFor() }], at: { 2: box('What for'), 3: box('Amount (₹)'), 4: (p) => p.locator('.side').getByRole('button', { name: 'Add expense' }) } },
  ] },
  salary: { page: '/accounts', icon: 'Coins', views: [
    { as: ACCOUNTANT, go: '/accounts', at: { 1: b('Pay salary') } },
    { as: ACCOUNTANT, go: '/accounts', w: 1440, do: [async (p) => { await b('Pay salary')(p).click(); await p.locator('.side').waitFor(); await p.getByLabel('Staff member').selectOption({ index: 5 }); await p.waitForTimeout(500) }], at: { 2: box('Staff member'), 3: box('Amount (₹)'), 4: (p) => p.locator('.side').getByRole('button', { name: 'Pay salary' }) } },
  ] },

  vehicles: { page: '/transport', icon: 'BusFront', views: [{ as: TRANSPORT, go: '/transport/vehicles', h: 900, at: { 1: c('.tabs'), 2: box('Bus number'), 3: box('Driver'), 4: b('Add vehicle') } }] },
  routes: { page: '/transport', icon: 'Route', views: [
    { as: TRANSPORT, go: '/transport/routes', at: { 1: box('Route name'), 2: b('Add route') } },
    { as: TRANSPORT, do: [first('/transport/routes', 1)], at: { 3: box('Stop name'), 4: b('Add stop') } },
  ] },
  riders: { page: '/transport', icon: 'UserPlus', views: [{ as: TRANSPORT, go: '/transport/students', at: { 1: box('Student name'), 2: box('Pickup stop'), 3: box('Starting month'), 4: b('Add student') } }] },
  'one-day': { page: '/transport', icon: 'TriangleAlert', views: [{ as: TRANSPORT, go: '/transport/changes', at: { 1: box('Route'), 2: box('What changes'), 3: box(/^Reason/), 4: b('Save and tell parents') } }] },

  'trip-start': { page: '/bus', icon: 'Play', views: [{ as: DRIVER, go: '/bus', at: { 1: part('Morning'), 2: b('Start morning trip'), 3: (p) => p.getByRole('link', { name: 'Call school' }) } }] },
  'trip-first': { page: '/bus', icon: 'MapPin', views: [{ as: DRIVER, trip: true, at: { 1: b('Reached Lake Road') } }, { as: DRIVER, trip: true, do: [async (p) => { if (!(await b('Undo Lake Road')(p).isVisible())) await b('Reached Lake Road')(p).click(); await b('Undo Lake Road')(p).waitFor() }], at: { 2: b('Undo Lake Road'), 3: b('Reached Garden Street') } }] },
  'trip-daily': { page: '/bus', icon: 'Navigation', views: [{ as: DRIVER, trip: true, at: { 1: c('.run .done'), 2: c('.run .next') } }] },
  'trip-missed': { page: '/bus', icon: 'UserX', views: [{ as: DRIVER, trip: true, at: { 1: (p) => p.getByRole('link', { name: 'Call Bilal Khan’s parent' }), 2: b('Bilal Khan missed the bus') } }] },
  'trip-end': { page: '/bus', icon: 'Flag', views: [{ as: DRIVER, trip: true, h: 1000, at: { 1: b('End trip') } }] },

  child: { page: '/my', icon: 'House', views: [{ as: PARENT, go: '/my', at: { 1: c('main .child .actions'), 2: part('Latest from school'), 3: c('.bell') } }] },
  'child-bus': { page: '/my/bus', icon: 'Bus', views: [{ as: PARENT, go: '/my/bus', at: { 1: c('.news'), 2: c('.track .mine'), 3: (p) => p.getByRole('link', { name: 'Call driver' }).first() } }] },
  'child-attendance': { page: '/my/attendance', icon: 'CalendarCheck', views: [{ as: PARENT, go: '/my/attendance', at: { 1: c('.month'), 2: c('.calendar'), 3: c('main .counts') } }] },
  'child-leave': { page: '/my/attendance', icon: 'CalendarX', views: [{ as: PARENT, go: '/my/attendance', h: 1150, at: { 1: box('First day'), 2: box('Reason'), 3: b('Send leave notice'), 4: b('Cancel this leave') } }] },
  'child-diary': { page: '/my/diary', icon: 'MessageSquare', views: [{ as: PARENT, go: '/my/diary', at: { 1: c('.chat li:not(.date)'), 2: c('.chat textarea'), 3: b('Send to school') } }] },
  'child-timetable': { page: '/my/timetable', icon: 'CalendarRange', views: [{ as: PARENT, go: '/my/timetable', at: { 1: c('main table tr.now', 'main .tabs') } }] },
  'child-tests': { page: '/my/tests', icon: 'FilePenLine', views: [
    { as: PARENT, go: '/my/tests', at: { 1: b(/Numbers quiz/) } },
    { as: PARENT, go: '/my/tests', do: [async (p) => { await b(/Numbers quiz/)(p).click(); await p.locator('.take').waitFor(); await p.getByLabel('10', { exact: true }).check() }], h: 1140, at: { 2: c('.take fieldset, .take li'), 3: b('Hand in') } },
  ] },
  'child-reports': { page: '/my/reports', icon: 'Award', views: [{ as: PARENT, go: '/my/reports', at: { 1: c('.card'), 2: b('Print or save as PDF') } }] },
  'child-fees': { page: '/my/fees', icon: 'ReceiptIndianRupee', views: [{ as: PARENT, go: '/my/fees', at: { 1: c('.sums'), 2: part('Receipts') } }] },
  'child-details': { page: '/my/details', icon: 'ClipboardPen', views: [{ as: PARENT, go: '/my/details', h: 900, at: { 1: part('What the school has'), 2: part('Fill in what is missing') } }] },
}

/** Where a page is in the menu of the app: the group, then the page. The app itself is in English. */
export const WHERE = {
  '/': ['Daily', 'Dashboard'], '/sections': ['Daily', 'Sections'], '/students': ['Daily', 'Students'], '/admissions': ['Daily', 'Admissions'], '/attendance': ['Daily', 'Attendance'], '/attendance-summary': ['Daily', 'Attendance summary'], '/tests': ['Daily', 'Tests'], '/exams': ['Daily', 'Exams and report cards'], '/diary': ['Daily', 'Diary'], '/timetable': ['Daily', 'Timetable'],
  '/accounts': ['Finance and transport', 'Accounts'], '/fees-due': ['Finance and transport', 'Fees due'], '/fees': ['Finance and transport', 'Fee structures'], '/bus': ['Finance and transport', 'My bus'], '/transport': ['Finance and transport', 'Transport'],
  '/staff': ['Staff and alumni', 'Staff'], '/staff-attendance': ['Staff and alumni', 'Staff attendance'], '/alumni': ['Daily', 'Students'],
  '/holidays': ['Setup and academics', 'Holidays'], '/syllabus': ['Setup and academics', 'Syllabus'], '/classes': ['Setup and academics', 'Classes and subjects'], '/school': ['Setup and academics', 'School settings'],
  '/my': ['My children'], '/my/attendance': ['Attendance and leave'], '/my/diary': ['Diary'], '/my/tests': ['Tests'], '/my/reports': ['Report cards'], '/my/fees': ['Fees and receipts'], '/my/bus': ['My bus'], '/my/timetable': ['Timetable'], '/my/details': ['Admission details'],
}
