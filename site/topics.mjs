/**
 * The guides: which topics each role gets, which screen each topic shows, and what each step points at.
 * The words are in `text/`, one file for each language. After changing a screen of the app, run `npm run pictures -w site`.
 */
export const GUIDES = {
  head: { icon: 'School', first: ['login', 'school-details', 'staff', 'sections', 'admit-many', 'fees'], topics: ['login', 'home', 'attendance', 'attendance-summary', 'staff-attendance', 'diary', 'students', 'parent-password', 'student-login', 'student-logins', 'admit', 'admit-many', 'qr', 'review', 'tests', 'exam-add', 'reports', 'timetable', 'sections', 'subject-teachers', 'accounts', 'fees', 'buses', 'staff', 'staff-password', 'promote', 'exit', 'holidays', 'classes', 'school-details', 'years', 'boards', 'rules', 'access', 'stand-in', 'style', 'payslip', 'report-problem', 'password'] },
  teacher: { icon: 'GraduationCap', first: ['login', 'my-sections', 'admit-many', 'my-timetable', 'attendance'], topics: ['login', 'attendance', 'leave', 'attendance-summary', 'diary', 'my-timetable', 'my-sections', 'student-logins', 'student-login', 'admit-many', 'tests', 'create-test', 'syllabus', 'marks', 'remarks', 'holidays-list', 'payslip', 'report-problem', 'password'] },
  accountant: { icon: 'Banknote', first: ['login', 'fees', 'accounts', 'receive'], topics: ['login', 'accounts', 'receive', 'receipt', 'discount', 'remind', 'salary', 'expense', 'waived', 'fees', 'holidays-list', 'payslip', 'report-problem', 'password'] },
  transport: { icon: 'Route', first: ['login', 'vehicles', 'routes', 'riders'], topics: ['login', 'vehicles', 'routes', 'riders', 'one-day', 'buses', 'holidays-list', 'payslip', 'report-problem', 'password'] },
  driver: { icon: 'Bus', first: ['login', 'trip-first', 'trip-daily', 'trip-end'], topics: ['login', 'trip-start', 'trip-first', 'trip-daily', 'trip-missed', 'trip-end', 'payslip', 'report-problem', 'password'] },
  parent: { icon: 'UsersRound', first: ['login', 'child', 'child-details', 'child-bus'], topics: ['login', 'child', 'child-bus', 'child-attendance', 'child-leave', 'child-diary', 'child-timetable', 'child-tests', 'child-reports', 'child-fees', 'child-details', 'child-login', 'holidays-list', 'password'] },
  student: { icon: 'Backpack', first: ['login', 'mine', 'mine-timetable', 'mine-diary'], topics: ['login', 'mine', 'mine-timetable', 'mine-diary', 'mine-tests', 'mine-reports', 'mine-attendance', 'mine-bus', 'holidays-list', 'password'] },
}

const [HEAD, TEACHER, CLASS_TEACHER, ACCOUNTANT, TRANSPORT, DRIVER, PARENT, STUDENT] = ['admin@demo.test', 'teacher@demo.test', 'teacher3@demo.test', 'accountant@demo.test', 'transport@demo.test', 'driver@demo.test', '80000 10001', 'YSN-ADM-0070']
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
  login: { views: [{ as: null, w: 900, h: 560, at: { 1: box('Phone, email or student login'), 2: box('Password'), 3: b('Log in') } }] },
  home: { page: '/', views: [{ as: HEAD, go: '/', at: { 1: c('#menu', '.menu-button'), 2: c('.stats'), 3: c('.tour-button'), 4: c('.top > .help', '.top .me') } }] },
  boards: { page: '/school', views: [{ as: HEAD, go: '/school/boards', h: 1240, do: [async (p) => { await p.locator('.courses input[type=checkbox]:not(:checked)').first().check() }], at: { 1: c('.tabs'), 2: c('.courses li:has(input:checked)'), 3: c('.save-bar .main'), 4: c('.add-own') } }] },
  classes: { page: '/classes', views: [{ as: HEAD, do: [first('/classes', 3)], list: '/classes', h: 1240, at: { 1: row(3), 2: box('Class or grade'), 3: c('.subject-rows li'), 4: b('Save class') } }] },
  years: { page: '/school', views: [{ as: HEAD, go: '/school/preferences', do: [async (p) => { await p.getByLabel('Highest discount allowed (%)').fill('25') }], at: { 1: box('Year starts from'), 2: box('Highest discount allowed (%)'), 3: b('Save preferences') } }] },
  staff: { page: '/staff', views: [{ as: HEAD, go: '/staff/new', list: '/staff', h: 900, at: { 1: c('.add-row'), 2: box('Phone'), 3: (p) => p.locator('fieldset').filter({ hasText: 'Accountant' }).last(), 4: b('Add staff') } }] },
  'staff-password': { page: '/staff', views: [{ as: HEAD, do: [first('/staff')], list: '/staff', h: 900, at: { 1: row(), 2: b('Reset password') } }] },
  sections: { page: '/sections', views: [{ as: HEAD, go: '/sections/new', list: '/sections', at: { 1: c('.add-row'), 2: box(/Class or grade/), 3: box('Section name'), 4: b('Add section') } }] },
  'subject-teachers': { page: '/sections', views: [{ as: HEAD, do: [first('/sections'), open('Subjects and teachers'), async (p) => { await p.getByLabel('Teacher for Numbers and Thinking').selectOption({ index: 1 }) }], list: '/sections', h: 1060, at: { 1: row(), 2: panel('Subjects and teachers'), 3: l('Teacher for Numbers and Thinking'), 4: c('.save-bar .main') } }] },
  admit: { page: '/admissions', views: [{ as: HEAD, go: '/admissions', h: 920, at: { 1: c('.tabs'), 2: box('First name *'), 3: (p) => p.locator('summary').filter({ hasText: 'Add optional details' }), 4: b('Admit student') } }] },
  'admit-many': { page: '/admissions', views: [{ as: HEAD, go: '/admissions', do: [(p) => b('A whole class')(p).click()], at: { 1: b('A whole class'), 2: box('Section'), 3: l(/Copy the rows from Excel/), 4: b('Admit students') } }] },
  students: { page: '/students', views: [{ as: HEAD, do: [first('/students', 1)], list: '/students', h: 900, at: { 1: c('.people .search'), 2: row(1), 3: panel('Student profile'), 4: panel('Fees and payments') } }] },
  'parent-password': { page: '/students', views: [{ as: HEAD, do: [first('/students', 1), open('Parent login')], h: 960, at: { 1: panel('Parent login'), 2: b('Reset parent’s password') } }] },
  'student-login': { page: '/students', views: [{ as: HEAD, do: [async (p) => { await p.goto('/students'); await p.locator('.people .search input').first().fill('Student 071'); await p.waitForTimeout(900); await row()(p).click(); await p.locator('.pane').waitFor() }, open('Student login')], h: 1000, at: { 1: panel('Student login'), 2: b('Reset student’s password'), 3: b('Turn off login') } }] },
  // The list can be made only once for a section, so the phone uses the next one.
  'student-logins': { page: '/sections', views: [
    { as: HEAD, do: [first('/sections', 6), open('Students')], h: 900, at: { 1: panel('Students'), 2: b('Create student logins') } },
    { as: HEAD, do: [async (p) => { await first('/sections', p.viewportSize().width < 500 ? 5 : 6)(p) }, open('Students'), async (p) => { await b('Create student logins')(p).click(); await b('Create logins')(p).click(); await p.locator('dialog table').waitFor() }], at: { 3: c('dialog table') } },
  ] },
  qr: { page: '/students', views: [{ as: HEAD, do: [first('/students', 2), open('Self-update'), async (p) => { await b('Make QR code')(p).click(); await p.locator('dialog').getByRole('button', { name: 'Make QR code' }).click(); await p.locator('.qr').waitFor() }], at: { 1: c('.qr'), 2: c('.link') } }] },
  review: { page: '/students', views: [{ as: HEAD, do: [first('/students')], list: '/students', at: { 1: c('.waiting'), 2: part('Details to review'), 3: b('Accept') } }] },
  attendance: { page: '/attendance', views: [
    { as: HEAD, go: '/attendance', at: { 1: l('Section'), 2: b(/Take today/) } },
    { as: HEAD, go: '/attendance', do: [async (p) => { await b(/Take today/)(p).click(); await p.locator('.roll button').nth(2).click() }], at: { 3: (p) => p.locator('.roll button').nth(2), 4: b('Save attendance') } },
  ] },
  'attendance-summary': { page: '/attendance-summary', views: [{ as: HEAD, go: '/attendance-summary', h: 900, at: { 1: l('Day'), 2: c('.summary tbody tr'), 3: c('.summary tfoot tr') } }] },
  'staff-attendance': { page: '/staff-attendance', views: [{ as: HEAD, go: '/staff-attendance', at: { 1: l('Day'), 2: c('.staff-day .letters'), 3: b('All present'), 4: b('Save attendance') } }] },
  timetable: { page: '/timetable', views: [{ as: HEAD, go: '/timetable', do: [async (p) => { await p.getByLabel('LKG A, Period 1').selectOption({ index: 1 }) }], at: { 1: (p) => p.locator('.tabs').nth(1), 2: l('Name of period 1'), 3: l('LKG A, Period 1'), 4: c('.save-bar .main') } }] },
  diary: { page: '/diary', views: [{ as: TEACHER, do: [async (p) => { await p.goto('/diary'); await p.locator('.people a').first().click(); await p.locator('.chat').waitFor() }], list: '/diary', at: { 1: c('.people a'), 2: c('.chat textarea'), 3: b('Add document'), 4: b('Send to section') } }] },
  tests: { page: '/tests', views: [{ as: TEACHER, do: [first('/tests')], list: '/tests', at: { 1: c('.people .tabs'), 2: row(), 3: part('Done') } }] },
  'exam-add': { page: '/exams', views: [{ as: HEAD, go: '/exams/new', list: '/exams', h: 900, at: { 1: c('.add-row'), 2: box('Name'), 3: box(/Share of the year/), 4: b('Add exam') } }] },
  reports: { page: '/exams', views: [{ as: HEAD, go: '/reports', do: [async (p) => { await p.getByLabel('Section', { exact: true }).selectOption({ label: 'UKG A' }); await p.waitForTimeout(500) }], at: { 1: l('Section'), 2: b('See card'), 3: b('Publish'), 4: (p) => p.getByRole('link', { name: 'Print all' }) } }] },
  accounts: { page: '/accounts', views: [{ as: ACCOUNTANT, go: '/accounts', at: { 1: c('.balance b'), 2: c('.balance .actions'), 3: c('.sums'), 4: c('.filters .tabs') } }] },
  fees: { page: '/fees', views: [
    { as: ACCOUNTANT, do: [first('/fees', 3)], list: '/fees', at: { 1: row(3), 2: b('Add fee') } },
    { as: ACCOUNTANT, do: [first('/fees', 3), async (p) => { await b('Add fee')(p).click(); await p.locator('.side').waitFor() }], w: 1440, at: { 3: (p) => p.locator('.side .field').first(), 4: (p) => p.locator('.side').getByRole('button', { name: 'Add fee' }) } },
  ] },
  buses: { page: '/bus', where: ['Finance and transport', 'Buses today'], views: [{ as: TRANSPORT, do: [first('/bus', 1)], list: '/bus', at: { 1: row(1), 2: part('Morning') } }] },
  holidays: { page: '/holidays', views: [{ as: HEAD, go: '/holidays', at: { 1: c('.entry .pair'), 2: b('Add holiday'), 3: b('Edit Sankranti') } }] },
  exit: { page: '/alumni', views: [
    { as: HEAD, do: [first('/students', 4), open('Exit student')], h: 980, at: { 1: b('Record exit') } },
    { as: HEAD, do: [first('/students', 4), open('Exit student'), async (p) => { await b('Record exit')(p).click(); await p.locator('.side').waitFor() }], w: 1440, at: { 2: (p) => p.locator('.side form'), 3: (p) => p.locator('.side').getByRole('button', { name: 'Record exit' }) } },
  ] },
  promote: { page: '/sections', last: true, views: [
    { as: HEAD, go: '/sections', h: 420, at: { 1: (p) => p.getByRole('link', { name: 'Move to next year' }) } },
    { as: HEAD, go: '/promote', do: [async (p) => {
      await p.locator('.panel, main .main').first().waitFor()
      if (await b('Make the next year ready')(p).count()) await b('Make the next year ready')(p).click()
      await p.locator('.panel summary').first().click(); await p.locator('.split select').nth(1).selectOption('leaves')
    }], h: 1000, at: { 2: (p) => p.locator('.split select').nth(1), 3: b(/^Save only/) } },
  ] },
  'school-details': { page: '/school', views: [{ as: HEAD, go: '/school/details', list: '/school', do: [async (p) => { await p.getByLabel('Address').fill('School Road, Your City 500001') }], at: { 1: box('School name'), 2: box('School phone'), 3: b('Save details') } }] },
  rules: { page: '/school', views: [{ as: HEAD, go: '/school/fees', list: '/school', do: [async (p) => { await p.locator('.setting select').first().selectOption({ index: 0 }) }], h: 900, at: { 1: (p) => p.locator('.people a[href="/school/fees"]'), 2: c('.setting select'), 3: c('.apply .main'), 4: (p) => p.getByRole('button', { name: 'See past changes' }).first() } }] },
  access: { page: '/school', views: [{ as: HEAD, go: '/school/access', at: { 1: c('.tabs'), 2: c('.roles select') } }] },
  'stand-in': { page: '/school', views: [
    { as: HEAD, go: '/school/person', at: { 1: c('.person .panel-row >> nth=-2') } },
    { as: HEAD, go: '/school/person', do: [async (p) => { await p.locator('.person .panel-row').nth(-2).click(); await b('Give full access')(p).waitFor() }], h: 1000, at: { 2: b('Give full access'), 4: c('.person .roles select') } },
    { as: HEAD, go: '/school/person', do: [async (p) => { await p.locator('.person .panel-row').nth(-2).click(); await b('Give full access')(p).click(); await p.getByRole('dialog').waitFor() }], at: { 3: l('For how long') } },
  ] },
  style: { page: '/school', views: [{ as: HEAD, go: '/school/colours-and-style', h: 1000, do: [async (p) => { await p.locator('.colours input').nth(3).check() }], at: { 1: c('.colours'), 2: c('.apply .main'), 3: c('.looks') } }] },
  'report-problem': { page: '/', where: ['Your name', 'Report a problem'], views: [
    { as: TEACHER, go: '/', do: [async (p) => { await p.locator('.top .me').click(); await p.waitForTimeout(200) }], h: 560, at: { 1: (p) => p.locator('#me').getByRole('button', { name: 'Report a problem' }) } },
    { as: TEACHER, go: '/', do: [async (p) => { await p.locator('.top .me').click(); await p.locator('#me').getByRole('button', { name: 'Report a problem' }).click(); await p.getByLabel('What is wrong?').fill('The total of Class 6 A is not right.') }], h: 700, at: { 2: l('What is wrong?'), 3: b('Send') } },
  ] },
  password: { page: '/password', views: [
    { as: TEACHER, go: '/', do: [async (p) => { await p.locator('.top .me').click(); await p.waitForTimeout(200) }], h: 560, at: { 1: (p) => p.locator('#me a[href="/password"]'), 4: (p) => p.locator('#me').getByRole('button', { name: 'Log out' }) } },
    { as: TEACHER, go: '/password', h: 620, at: { 2: (p) => p.locator('main .field').nth(1), 3: b('Change password') } },
  ] },

  'my-sections': { page: '/sections', views: [{ as: TEACHER, do: [first('/sections'), open('Students')], list: '/sections', at: { 1: row(), 2: panel('Subjects and teachers'), 3: panel('Students') } }] },
  leave: { page: '/attendance', views: [{ as: TEACHER, go: '/attendance', do: [(p) => b(/Take today/)(p).click()], at: { 1: (p) => p.locator('.roll li').first(), 2: b('Save attendance') } }] },
  'my-timetable': { page: '/timetable', views: [{ as: TEACHER, go: '/timetable', at: { 1: c('.week tr.now'), 2: b('Print') } }] },
  syllabus: { page: '/syllabus', views: [{ as: TEACHER, do: [first('/syllabus')], list: '/syllabus', at: { 1: row(), 2: b('Add chapter'), 3: b('Add question'), 4: b('Paste from Excel') } }] },
  'create-test': { page: '/tests', views: [{ as: TEACHER, go: '/tests/new', do: [async (p) => { await p.locator('.pane').getByLabel('Subject', { exact: true }).selectOption({ index: 1 }); await p.getByLabel('Name of the test').fill('Counting test'); for (const q of await p.locator('.pane .choose input').all()) await q.check() }], list: '/tests', h: 960, at: { 1: c('.add-row'), 2: (p) => p.locator('.pane .field').first(), 3: c('.pane .choose'), 4: b(/^Give test/) } }] },
  marks: { page: '/exams', views: [{ as: CLASS_TEACHER, do: [first('/exams'), async (p) => { await p.locator('.pane a[href*="papers"]').last().click(); await p.locator('.marks').waitFor(); await p.locator('.marks input').first().fill('61') }], at: { 1: c('.marks input'), 2: c('.marks select'), 3: b(/^Save/) } }] },
  remarks: { page: '/exams', views: [{ as: CLASS_TEACHER, go: '/reports', do: [async (p) => { await p.getByLabel('Section', { exact: true }).selectOption({ label: 'UKG A' }); await p.waitForTimeout(500) }], at: { 1: l('Section'), 2: b('Add remark'), 3: b('See card') } }] },

  'holidays-list': { page: '/holidays', views: [{ as: TEACHER, go: '/holidays', at: { 1: c('.holidays li'), 2: l('Find a holiday or month') } }] },
  receive: { page: '/fees-due', views: [{ as: ACCOUNTANT, do: [first('/fees-due', 1)], list: '/fees-due', h: 1040, at: { 1: row(1), 2: box('Amount received (₹)'), 3: box('Paid by'), 4: (p) => p.locator('form').getByRole('button', { name: 'Receive payment' }) } }] },
  receipt: { page: '/accounts', views: [{ as: HEAD, do: [async (p) => { await p.goto('/accounts'); await p.getByRole('button', { name: /^Receipt \d/ }).first().click(); await p.locator('.receipt').waitFor() }], h: 900, at: { 1: c('.receipt'), 2: b('Print or save as PDF'), 3: b('Cancel this receipt') } }] },
  discount: { page: '/fees-due', views: [{ as: HEAD, do: [first('/fees-due', 1), (p) => b('Discount or waive')(p).click()], h: 900, at: { 1: (p) => p.locator('dialog .tabs'), 2: (p) => p.locator('dialog label').filter({ hasText: 'Tuition' }).first(), 3: (p) => p.locator('dialog .field').last(), 4: b('Give discount') } }] },
  waived: { page: '/accounts', views: [{ as: ACCOUNTANT, go: '/accounts', h: 920, do: [async (p) => { await b('Discounts and waivers')(p).click(); await p.waitForTimeout(400) }], at: { 1: c('.month'), 2: b('Discounts and waivers'), 3: c('main table tbody tr') } }] },
  remind: { page: '/fees-due', views: [{ as: ACCOUNTANT, go: '/fees-due', at: { 1: l('Show'), 2: l('Section'), 3: b('Remind parents') } }] },
  expense: { page: '/accounts', views: [
    { as: ACCOUNTANT, go: '/accounts', at: { 1: b('Add expense') } },
    { as: ACCOUNTANT, go: '/accounts', w: 1440, do: [async (p) => { await b('Add expense')(p).click(); await p.locator('.side').waitFor() }], at: { 2: box('What for'), 3: box('Amount (₹)'), 4: (p) => p.locator('.side').getByRole('button', { name: 'Add expense' }) } },
  ] },
  salary: { page: '/accounts', views: [
    { as: ACCOUNTANT, go: '/accounts', at: { 1: b('Pay salary') } },
    { as: ACCOUNTANT, go: '/accounts', w: 1440, do: [async (p) => { await b('Pay salary')(p).click(); await p.locator('.side').waitFor(); await p.getByLabel('Staff member').selectOption({ index: 6 }); await p.waitForTimeout(500) }], h: 1200, at: { 2: box('Staff member'), 3: box('Amount (₹)'), 4: (p) => p.locator('.side').getByRole('button', { name: 'Pay salary' }) } },
  ] },

  payslip: { page: '/payslips', views: [
    { as: TEACHER, go: '/payslips', at: { 1: c('.history a') } },
    { as: TEACHER, go: '/payslips', do: [async (p) => { await p.locator('.history a').first().click(); await p.locator('.receipt').waitFor() }], h: 1000, at: { 2: c('.take-home'), 3: b('Print or save as PDF') } },
  ] },

  vehicles: { page: '/transport', views: [{ as: TRANSPORT, go: '/transport/vehicles', h: 900, at: { 1: c('.tabs'), 2: box('Bus number'), 3: box('Driver'), 4: b('Add vehicle') } }] },
  routes: { page: '/transport', views: [
    { as: TRANSPORT, go: '/transport/routes', at: { 1: box('Route name'), 2: b('Add route') } },
    { as: TRANSPORT, do: [first('/transport/routes', 1)], at: { 3: box('Stop name'), 4: b('Add stop') } },
  ] },
  riders: { page: '/transport', views: [{ as: TRANSPORT, go: '/transport/students', at: { 1: box('Student name'), 2: box('Pickup stop'), 3: box('Starting month'), 4: b('Add student') } }] },
  'one-day': { page: '/transport', views: [{ as: TRANSPORT, go: '/transport/changes', at: { 1: box('Route'), 2: box('What changes'), 3: box(/^Reason/), 4: b('Save and tell parents') } }] },

  'trip-start': { page: '/bus', views: [{ as: DRIVER, go: '/bus', at: { 1: part('Morning'), 2: b('Start morning trip'), 3: (p) => p.getByRole('link', { name: 'Call school' }) } }] },
  'trip-first': { page: '/bus', views: [{ as: DRIVER, trip: true, at: { 1: b('Reached Stop A') } }, { as: DRIVER, trip: true, do: [async (p) => { if (!(await b('Undo Stop A')(p).isVisible())) await b('Reached Stop A')(p).click(); await b('Undo Stop A')(p).waitFor() }], at: { 2: b('Undo Stop A'), 3: b('Reached Stop B') } }] },
  'trip-daily': { page: '/bus', views: [{ as: DRIVER, trip: true, at: { 1: c('.run .done'), 2: c('.run .next') } }] },
  'trip-missed': { page: '/bus', views: [{ as: DRIVER, trip: true, at: { 1: (p) => p.getByRole('link', { name: 'Call Student 002’s parent' }), 2: b('Student 002 missed the bus') } }] },
  'trip-end': { page: '/bus', views: [{ as: DRIVER, trip: true, h: 1000, at: { 1: b('End trip') } }] },

  child: { page: '/my', views: [{ as: PARENT, go: '/my', at: { 1: c('main .child .actions'), 2: part('Latest from school'), 3: c('.bell') } }] },
  'child-bus': { page: '/my/bus', views: [{ as: PARENT, go: '/my/bus', at: { 1: c('.news'), 2: c('.track .mine'), 3: (p) => p.getByRole('link', { name: 'Call driver' }).first() } }] },
  'child-attendance': { page: '/my/attendance', views: [{ as: PARENT, go: '/my/attendance', at: { 1: c('.month'), 2: c('.calendar'), 3: c('main .counts') } }] },
  'child-leave': { page: '/my/attendance', views: [{ as: PARENT, go: '/my/attendance', h: 1150, at: { 1: box('First day'), 2: box('Reason'), 3: b('Send leave notice'), 4: b('Cancel this leave') } }] },
  'child-diary': { page: '/my/diary', views: [{ as: PARENT, go: '/my/diary', at: { 1: c('.chat li:not(.date)'), 2: c('.chat textarea'), 3: b('Send to school') } }] },
  'child-timetable': { page: '/my/timetable', views: [{ as: PARENT, go: '/my/timetable', at: { 1: c('main table tr.now', 'main .tabs') } }] },
  'child-tests': { page: '/my/tests', views: [
    { as: PARENT, go: '/my/tests', at: { 1: b(/Numbers quiz/) } },
    { as: PARENT, go: '/my/tests', do: [async (p) => { await b(/Numbers quiz/)(p).click(); await p.locator('.take').waitFor(); await p.getByLabel('10', { exact: true }).check() }], h: 1140, at: { 2: c('.take fieldset, .take li'), 3: b('Hand in') } },
  ] },
  'child-reports': { page: '/my/reports', views: [{ as: PARENT, go: '/my/reports', at: { 1: c('.card'), 2: b('Print or save as PDF') } }] },
  'child-fees': { page: '/my/fees', views: [{ as: PARENT, go: '/my/fees', at: { 1: c('.sums'), 2: part('Receipts') } }] },
  'child-details': { page: '/my/details', views: [{ as: PARENT, go: '/my/details', h: 900, at: { 1: part('What the school has'), 2: part('Fill in what is missing') } }] },
  'child-login': { page: '/my/login', views: [{ as: PARENT, go: '/my/login', h: 620, at: { 1: c('main .facts, main dl'), 2: b('Reset password') } }] },

  mine: { page: '/my', where: ['My page'], views: [{ as: STUDENT, go: '/my', at: { 1: c('main .child .actions'), 2: part('Latest from school'), 3: c('.bell') } }] },
  'mine-timetable': { page: '/my/timetable', views: [{ as: STUDENT, go: '/my/timetable', at: { 1: c('main table tr.now', 'main .tabs') } }] },
  'mine-attendance': { page: '/my/attendance', where: ['Attendance'], views: [{ as: STUDENT, go: '/my/attendance', at: { 1: c('.month'), 2: c('.calendar'), 3: c('main .counts') } }] },
  'mine-diary': { page: '/my/diary', views: [{ as: STUDENT, go: '/my/diary', at: { 1: c('.chat li:not(.date)', '.chat li:not(.date) >> nth=1'), 2: c('.chat textarea'), 3: b('Send to school') } }] },
  'mine-tests': { page: '/my/tests', views: [
    { as: STUDENT, go: '/my/tests', at: { 1: b(/Plants quiz/) } },
    { as: STUDENT, go: '/my/tests', do: [async (p) => { await b(/Plants quiz/)(p).click(); await p.locator('.take').waitFor(); await p.getByLabel('Leaf', { exact: true }).check() }], h: 960, at: { 2: c('.take fieldset, .take li'), 3: b('Hand in') } },
  ] },
  'mine-reports': { page: '/my/reports', views: [{ as: STUDENT, go: '/my/reports', at: { 1: c('.card'), 2: b('Print or save as PDF') } }] },
  'mine-bus': { page: '/my/bus', views: [{ as: STUDENT, go: '/my/bus', at: { 1: part('Morning'), 2: (p) => p.getByRole('link', { name: 'Call school' }) } }] },
}

/** Where a page is in the menu of the app: the group, then the page. The app itself is in English. */
export const WHERE = {
  '/': ['Daily', 'Dashboard'], '/sections': ['Daily', 'Sections'], '/students': ['Daily', 'Students'], '/admissions': ['Daily', 'Admissions'], '/attendance': ['Daily', 'Attendance'], '/attendance-summary': ['Daily', 'Attendance summary'], '/tests': ['Daily', 'Tests'], '/exams': ['Daily', 'Exams and report cards'], '/diary': ['Daily', 'Diary'], '/timetable': ['Daily', 'Timetable'],
  '/accounts': ['Finance and transport', 'Accounts'], '/fees-due': ['Finance and transport', 'Fees due'], '/fees': ['Finance and transport', 'Fee structures'], '/bus': ['Finance and transport', 'My bus'], '/transport': ['Finance and transport', 'Transport'],
  '/staff': ['Staff and alumni', 'Staff'], '/staff-attendance': ['Staff and alumni', 'Staff attendance'], '/payslips': ['Staff and alumni', 'My payslips'], '/alumni': ['Daily', 'Students'],
  '/holidays': ['Setup and academics', 'Holidays'], '/syllabus': ['Setup and academics', 'Syllabus'], '/classes': ['Setup and academics', 'Classes and subjects'], '/school': ['Setup and academics', 'School settings'],
  '/my': ['My children'], '/my/attendance': ['Attendance and leave'], '/my/diary': ['Diary'], '/my/tests': ['Tests'], '/my/reports': ['Report cards'], '/my/fees': ['Fees and receipts'], '/my/bus': ['My bus'], '/my/timetable': ['Timetable'], '/my/details': ['Admission details'], '/my/login': ['Student login'],
}
