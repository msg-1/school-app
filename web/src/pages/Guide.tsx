import { useLocation } from 'react-router'
import type { Me } from '../api'
import { Page, useMe } from '../ui'

type Topic = { path: string; title: string; show: (me: Me) => boolean; steps: string[] }
const edits = (area: keyof Me['access']) => (me: Me) => me.access[area] === 'edit'
const sees = (area: keyof Me['access']) => (me: Me) => me.access[area] !== 'none'
const parent = (me: Me) => me.children.length > 0
const uses = (m: string) => (me: Me) => parent(me) && me.school!.modules.includes(m)

/** One topic per screen. Each person sees only what they can use. Update a topic when its screen changes. */
const TOPICS: Topic[] = [
  { path: '/classes', title: 'Set up classes and subjects', show: edits('school'), steps: ['Open Classes and subjects.', 'Choose Add CBSE classes for a ready-made list, or Add board for your own.', 'Select any class or subject to rename or remove it.', 'Mark a subject as elective when only some students take it.'] },
  { path: '/sections', title: 'Create sections and give them teachers', show: edits('batches'), steps: ['Open Sections and choose Add section.', 'Pick the class, the section name and the class teacher.', 'Open the section to choose a teacher for each subject. Each choice saves straight away.', 'For elective subjects, open Who takes each elective and tick the students.'] },
  { path: '/admissions', title: 'Admit students', show: (me) => ['own', 'edit'].includes(me.access.students), steps: ['Open Admissions. Choose One student or A whole class.', 'For a class, copy four columns from Excel: admission number, first name, last name and phone. Paste them in the box.', 'Check the table, then admit. If any row is wrong, nobody is admitted, so you can fix it and try again.', 'Give each parent the temporary password. It is shown only once.', 'Brothers and sisters with the same phone number share one parent login.'] },
  { path: '/students', title: 'Find and change a student', show: sees('students'), steps: ['Search by name, admission number or phone.', 'Open a student to see their details.', 'With full access you can change details or section, and reset the parent’s password.', 'Ask parent for missing details makes a QR code and link. The parent fills in only the empty fields.', 'When they send it, open the student and accept or reject what they wrote.'] },
  { path: '/alumni', title: 'When a student leaves', show: edits('students'), steps: ['Open the student and choose Record exit.', 'Enter the last day, the TC number and the reason.', 'They move to Alumni. If it was a mistake, open them there and choose Bring back.'] },
  { path: '/attendance', title: 'Take attendance', show: sees('attendance'), steps: ['Open Attendance and pick your section.', 'Choose Take today’s attendance. Everyone starts as present.', 'Tap those who are absent, then save. Their parents get an alert in the app.', 'Students whose parents sent a leave notice are already marked absent.', 'To correct a day, select its date at the top of the register.'] },
  { path: '/attendance-summary', title: 'See the whole school’s attendance', show: sees('attendance'), steps: ['Open Attendance summary to see each section for one day.', 'Not taken means that nobody has saved attendance for that section yet.'] },
  { path: '/syllabus', title: 'Add chapters and questions', show: sees('tests'), steps: ['Open Syllabus and choose a subject.', 'Add a chapter, then its questions. Each question has 2 to 6 options and one right answer.', 'To add many, copy them from Excel: question, options, the letter of the right one, marks. Choose Paste from Excel.'] },
  { path: '/tests', title: 'Give an online test', show: sees('tests'), steps: ['Open Tests and choose New test.', 'Pick the subject, the sections, the last day and the questions.', 'Parents get an alert. The student takes it in the parent app, once.', 'Open the test to see scores, who has not done it, and each student’s answers.', 'If a marked answer was wrong, choose The marked answer is wrong. Every score is worked out again.'] },
  { path: '/exams', title: 'Set up an exam', show: edits('exams'), steps: ['Open Exams and report cards, and choose Add exam.', 'Enter its share of the year. The exams of a section must add up to 100% for a year report.', 'Every subject gets a paper. Open the exam to change its marks, or to remove a subject with no exam.'] },
  { path: '/exams', title: 'Enter marks', show: sees('exams'), steps: ['Open Exams and report cards, then the exam, then your subject.', 'Type the marks. Choose Absent for someone who missed it, which counts as zero.', 'Choose Excused to leave the paper out, such as for a student who joined later.', 'Save. You can come back and finish later.'] },
  { path: '/reports', title: 'Report cards', show: sees('exams'), steps: ['Open Exams and report cards and choose Report cards. Pick the section and the exam, or Whole year.', 'The class teacher adds a remark for each student.', 'When all marks are in, an admin chooses Publish. Parents then see the cards, and marks are locked.', 'To correct something, an admin takes the cards back, fixes it and publishes again.', 'Print all puts one card on each page.'] },
  { path: '/staff', title: 'Add staff', show: edits('staff'), steps: ['Open Staff and choose Add staff.', 'Enter a phone number or email. They log in with it.', 'Tick one or more roles. A person with several roles gets the access of all of them.', 'When someone leaves, open them and switch off Works here.'] },
  { path: '/staff-attendance', title: 'Take staff attendance', show: edits('staff_attendance'), steps: ['Open Staff attendance and pick the day.', 'Everyone starts as present. Change those who were not, and add remarks if needed.', 'Save. You can correct a past day the same way.'] },
  { path: '/timetable', title: 'Make the timetable', show: edits('timetable'), steps: ['Open Timetable and choose Change periods. Add each period and break with its times.', 'Pick a day, then choose Change. Select a subject for each section and period.', 'Tick other days to use the same plan for them.', 'If a teacher is in two sections at once, a warning shows at the top. You can still save.'] },
  { path: '/timetable', title: 'See your periods', show: (me) => me.access.timetable === 'own', steps: ['Open Timetable. It shows only the periods you teach.', 'Today’s row is highlighted.'] },
  { path: '/diary', title: 'Write to parents', show: sees('diary'), steps: ['Open Diary and choose a section. The office can also write to the whole school.', 'To write to one parent, open the student and choose Write to parent.', 'Replies show under Conversations, and you get an alert.', 'Messages cannot be changed or deleted, so read them once before sending.'] },
  { path: '/fees', title: 'Set up fees', show: edits('fees'), steps: ['Open Fee structures and choose Add fee.', 'Enter a name and the total for the year, and pick how it is split. You can change each date and amount.', 'Tick the sections. Their students are charged at once.', 'New admissions only charges students admitted for this year. Only students you pick is for things like swimming: switch it on in each student’s fees.', 'If you change a fee later, instalments that are already part paid keep their old amount.'] },
  { path: '/fees-due', title: 'Receive a fee payment', show: edits('fees'), steps: ['Open Accounts and choose Receive payment, or open the student and choose Fees.', 'Type the amount. It fills the oldest fees first. You can change the split.', 'Save, then print the receipt or save it as a PDF. The parent also sees it in the app.', 'Made a mistake? Open the receipt and cancel it with a reason, then enter it again. Receipts are never deleted.'] },
  { path: '/fees-due', title: 'Remind parents about fees', show: edits('fees'), steps: ['Open Fees due. It lists everyone past a due date.', 'Pick a section if you want, then choose Remind parents.', 'Each parent gets at most one alert a day.'] },
  { path: '/accounts', title: 'Expenses, salaries and the balance', show: edits('accounts'), steps: ['Open Accounts. It shows the month’s opening, received, paid out and closing.', 'Choose Add expense or Pay salary. The salary form shows that month’s attendance.', 'Set the balance you started with in Admin settings.', 'A cancelled entry shows on the day it was cancelled, so earlier months do not change.'] },
  { path: '/promote', title: 'Move everyone to the next year', show: edits('batches'), steps: ['In School details, add the next year. In Sections, create its sections.', 'Copy fees to the new sections from Fee structures.', 'In Sections, choose Move to next year. Do one section at a time.', 'Each student is set to the next class. Change it for anyone who repeats, and record an exit for those leaving.', 'When every section is empty, go to School details and start the new year.'] },
  { path: '/my/tests', title: 'Take a test', show: uses('tests'), steps: ['Open Tests and choose the one to take.', 'Pick an answer for each question, then choose Hand in. A test can be taken only once.', 'The score shows at once. The right answers show after the last day.'] },
  { path: '/my/reports', title: 'See report cards', show: uses('exams'), steps: ['Open Report cards. The newest one is shown first.', 'Choose Print or save as PDF to keep a copy.'] },
  { path: '/my/fees', title: 'See fees and receipts', show: uses('fees'), steps: ['Open Fees and receipts to see what is due and what you paid.', 'Open a receipt to print it or save it as a PDF.', 'Pay at the school office. Online payment is not available in the app yet.'] },
  { path: '/holidays', title: 'Add holidays', show: edits('holidays'), steps: ['Open Holidays and choose Add holiday.', 'Enter the reason and the days.', 'Attendance is closed on these days. Weekly days off are in Admin settings.'] },
  { path: '/settings', title: 'Change how the app works', show: edits('settings'), steps: ['Open Admin settings.', 'Change a setting. Leave the date empty for today, or pick a later date.', 'See past changes shows who changed it. You can undo the last change there.', 'Under What each role can do, choose what teachers and others may see or change.'] },
  { path: '/my/attendance', title: 'See attendance and send leave', show: uses('attendance'), steps: ['Open Attendance and leave to see each day of the month.', 'To tell the school about leave, enter the days and the reason, then send. The class teacher gets an alert.', 'You can cancel leave until its last day is over.'] },
  { path: '/my/diary', title: 'Read and reply to the school', show: uses('diary'), steps: ['Open Diary to read notes from the school.', 'Write in the box to reply. It goes to the class teacher.'] },
  { path: '/my/details', title: 'Fill in missing details', show: parent, steps: ['Open Admission details.', 'Fill in the empty fields and send them. The school checks them first.', 'To correct something already saved, ask the school office.'] },
  { path: '/password', title: 'Change your password', show: () => true, steps: ['Choose Change password in the menu.', 'Enter your old password and a new one.', 'If you forgot it, ask your school office to reset it.'] },
]

export function Guide() {
  const { me } = useMe()
  // The menu link carries the page it was opened from, so that topic opens first.
  const from = useLocation().hash.slice(1)
  return (
    <Page title="User guide" note="Choose a task to see its steps.">
      <div className="guide narrow wide">
        {TOPICS.filter((t) => t.show(me)).map((t) => (
          <details key={t.title} open={t.path === from || (from.startsWith('/students/') && t.path === '/students')}><summary>{t.title}</summary><ol>{t.steps.map((s) => <li key={s}>{s}</li>)}</ol></details>
        ))}
      </div>
    </Page>
  )
}
