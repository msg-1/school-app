/** The boards with ready-made classes, in the order that School settings shows them. To add a board, name it here and add its templates below. */
export const BOARDS = ['CBSE', 'ICSE', 'State Board'] as const

/**
 * Ready-made classes and subjects. A school can rename, add or remove anything after adding one. "?" marks an elective.
 * Rules of a subject are written only where the board's own papers state them. Classes below 9 have none, because schools set those exams themselves.
 * `tag` goes after a class name that the school already has, so two boards never both have a "Class 1 A".
 */
type Rules = { pass?: number; passOn?: 'total' | 'both' | 'theory'; gradeOnly?: boolean; partOf?: string; theoryMax?: number; internalMax?: number }
export type SubjectInput = { name: string; elective: boolean; pass: number | null; passOn: 'total' | 'both' | 'theory'; gradeOnly: boolean; partOf: string; theoryMax: number | null; internalMax: number | null }
type Entry = string | [string, Rules]
/** A template's subject with every rule filled in. */
export function subject(e: Entry): SubjectInput {
  const [name, rules] = typeof e === 'string' ? [e, {}] : e
  return { pass: null, passOn: 'total', gradeOnly: false, partOf: '', theoryMax: null, internalMax: null, ...rules, name: name.replace('?', ''), elective: name.endsWith('?') }
}
type Template = { key: string; board: (typeof BOARDS)[number]; tag: string; name: string; other: string; classes: { name: string; subjects: Entry[] }[] }

const all = (names: string[], rules: Rules): Entry[] => names.map((name) => [name, rules])
const GRADE = { gradeOnly: true }
const HALF = { theoryMax: 50, internalMax: 50 }
const WRITTEN = { passOn: 'theory' } as const
const LAB = { theoryMax: 70, internalMax: 30 }
/** CBSE Classes 11 and 12: with a practical, both parts must be passed. */
const PRACTICAL = { ...LAB, passOn: 'both' } as const
const same = (names: string[], subjects: Entry[]) => names.map((name) => ({ name, subjects }))
const EARLY = ['Language and Literacy', 'Numbers and Thinking', 'Physical Development', 'Social and Emotional Development', 'Art and Music']
const GAMES = 'Health and Physical Education'
const KG = same(['Nursery', 'LKG', 'UKG'], EARLY)
const LAST = ['Class 11', 'Class 12']

export const TEMPLATES: Template[] = [
  { key: 'pre-primary', board: 'CBSE', tag: 'CBSE', name: 'Pre-Primary', other: 'Kindergarten, KG', classes: KG },
  {
    key: 'primary',
    board: 'CBSE',
    tag: 'CBSE',
    name: 'Primary',
    other: 'Lower Primary, Classes 1-5',
    classes: [
      ...same(['Class 1', 'Class 2'], ['English', 'Mathematics', 'Hindi?', 'Telugu?', 'Art Education', GAMES]),
      ...same(['Class 3', 'Class 4', 'Class 5'], ['English', 'Mathematics', 'Hindi?', 'Telugu?', 'The World Around Us', 'Art Education', GAMES]),
    ],
  },
  {
    key: 'middle',
    board: 'CBSE',
    tag: 'CBSE',
    name: 'Middle School',
    other: 'Upper Primary, Classes 6-8',
    classes: same(['Class 6', 'Class 7', 'Class 8'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', 'Vocational Education', 'Art Education', GAMES]),
  },
  {
    key: 'secondary',
    board: 'CBSE',
    tag: 'CBSE',
    name: 'Secondary',
    other: 'High School, Classes 9-10',
    // Class 9: circular Acad-70/2026 and the Secondary Curriculum 2026-27. Class 10 of 2026-27 stays on the scheme before it. From 2027-28 it follows Class 9.
    classes: [
      ...same(['Class 9'], [
        ...all(['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science'], { passOn: 'both' }),
        ...all(['Third language: Hindi?', 'Third language: Telugu?', 'Third language: Sanskrit?', 'Art Education', 'Physical Education and Well-being', 'Vocational Education'], GRADE),
      ]),
      ...same(['Class 10'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', ['Information Technology?', HALF], ...all(['Art Education', GAMES], GRADE)]),
    ],
  },
  {
    key: 'science',
    board: 'CBSE',
    tag: 'Science',
    name: 'Senior Secondary Science',
    other: '10+2 Science, Classes 11-12',
    classes: same(LAST, ['English', ...all(['Physics', 'Chemistry'], PRACTICAL), 'Mathematics?', ...all(['Biology?', 'Computer Science?', 'Physical Education?'], PRACTICAL)]),
  },
  {
    key: 'commerce',
    board: 'CBSE',
    tag: 'Commerce',
    name: 'Senior Secondary Commerce',
    other: '10+2 Commerce, Classes 11-12',
    classes: same(LAST, ['English', 'Accountancy', 'Business Studies', 'Economics', 'Mathematics?', ...all(['Informatics Practices?', 'Physical Education?'], PRACTICAL)]),
  },
  {
    key: 'humanities',
    board: 'CBSE',
    tag: 'Humanities',
    name: 'Senior Secondary Humanities',
    other: '10+2 Arts, Classes 11-12',
    classes: same(LAST, ['English', 'History', 'Political Science', ['Geography?', PRACTICAL], 'Economics?', ['Psychology?', PRACTICAL], 'Sociology?', ['Physical Education?', PRACTICAL]]),
  },
  { key: 'icse-pre-primary', board: 'ICSE', tag: 'ICSE', name: 'ICSE Pre-Primary', other: 'Kindergarten, KG', classes: KG },
  {
    key: 'icse-primary',
    board: 'ICSE',
    tag: 'ICSE',
    name: 'ICSE Primary',
    other: 'Classes 1-5',
    classes: [
      ...same(['Class 1', 'Class 2'], ['English', 'Hindi?', 'Telugu?', 'Mathematics', 'Environmental Studies', 'Art Education', 'Physical Education']),
      ...same(['Class 3', 'Class 4', 'Class 5'], ['English', 'Hindi?', 'Telugu?', 'Mathematics', 'Science', 'Social Studies', 'Computer Studies', 'Art Education', 'Physical Education']),
    ],
  },
  {
    key: 'icse-middle',
    board: 'ICSE',
    tag: 'ICSE',
    name: 'ICSE Middle School',
    other: 'Upper Primary, Classes 6-8',
    classes: same(['Class 6', 'Class 7', 'Class 8'], ['English Language', 'English Literature', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'History and Civics', 'Geography', 'Computer Studies', 'Art Education', 'Physical Education']),
  },
  {
    key: 'icse-secondary',
    board: 'ICSE',
    tag: 'ICSE',
    name: 'ICSE Secondary',
    other: 'High School, Classes 9-10',
    // Regulations ICSE 2027: English, HCG and Science are one subject each, with several papers. Group III is half theory, half internal.
    classes: same(['Class 9', 'Class 10'], [
      ...all(['English Language', 'Literature in English'], { partOf: 'English' }), 'Hindi?', 'Telugu?', ...all(['History and Civics', 'Geography'], { partOf: 'History, Civics and Geography' }),
      'Mathematics', ...all(['Physics?', 'Chemistry?', 'Biology?'], { partOf: 'Science' }), 'Economics?', 'Commercial Studies?', ...all(['Computer Applications?', 'Physical Education?'], HALF),
    ]),
  },
  {
    key: 'isc-science',
    board: 'ICSE',
    tag: 'ISC Science',
    name: 'ISC Science',
    other: '10+2 Science, Classes 11-12',
    classes: same(LAST, ['English', ...all(['Physics', 'Chemistry'], LAB), 'Mathematics?', ...all(['Biology?', 'Computer Science?'], LAB), 'Physical Education?']),
  },
  {
    key: 'isc-commerce',
    board: 'ICSE',
    tag: 'ISC Commerce',
    name: 'ISC Commerce',
    other: '10+2 Commerce, Classes 11-12',
    classes: same(LAST, ['English', 'Accounts', 'Commerce', 'Economics', 'Mathematics?', ['Computer Science?', LAB], 'Physical Education?']),
  },
  {
    key: 'isc-humanities',
    board: 'ICSE',
    tag: 'ISC Humanities',
    name: 'ISC Humanities',
    other: '10+2 Arts, Classes 11-12',
    classes: same(LAST, ['English', 'History', 'Political Science', 'Geography?', 'Economics?', 'Psychology?', 'Sociology?', 'Physical Education?']),
  },
  // The subjects taught in Telangana and Andhra Pradesh. A school in another state changes the languages.
  { key: 'state-pre-primary', board: 'State Board', tag: 'State', name: 'State Board Pre-Primary', other: 'Kindergarten, KG', classes: KG },
  {
    key: 'state-primary',
    board: 'State Board',
    tag: 'State',
    name: 'State Board Primary',
    other: 'Classes 1-5',
    classes: [
      ...same(['Class 1', 'Class 2'], ['Telugu?', 'Hindi?', 'English', 'Mathematics', 'Art Education', 'Physical Education']),
      ...same(['Class 3', 'Class 4', 'Class 5'], ['Telugu?', 'Hindi?', 'English', 'Mathematics', 'Environmental Studies', 'Art Education', 'Physical Education']),
    ],
  },
  {
    key: 'state-middle',
    board: 'State Board',
    tag: 'State',
    name: 'State Board Upper Primary',
    other: 'Classes 6-7',
    classes: same(['Class 6', 'Class 7'], ['Telugu?', 'Hindi?', 'English', 'Mathematics', 'General Science', 'Social Studies', 'Art Education', 'Physical Education']),
  },
  {
    key: 'state-secondary',
    board: 'State Board',
    tag: 'State',
    name: 'State Board High School',
    other: 'SSC, Classes 8-10',
    // Class 10 as on the Telangana memo: there is no lowest mark for internals, and the second language passes at 20. Hindi is the usual second language.
    classes: [
      ...same(['Class 8', 'Class 9'], ['Telugu?', 'Hindi?', 'English', 'Mathematics', 'Physical Science', 'Biological Science', 'Social Studies', 'Physical Education']),
      ...same(['Class 10'], [['Telugu?', WRITTEN], ['Hindi?', { ...WRITTEN, pass: 20 }], ...all(['English', 'Mathematics', 'Physical Science', 'Biological Science', 'Social Studies'], WRITTEN), ['Physical Education', GRADE]]),
    ],
  },
  ...([
    ['mpc', 'MPC', ['Mathematics', 'Physics', 'Chemistry']],
    ['bipc', 'BiPC', ['Botany', 'Zoology', 'Physics', 'Chemistry']],
    ['mec', 'MEC', ['Mathematics', 'Economics', 'Commerce']],
    ['cec', 'CEC', ['Civics', 'Economics', 'Commerce']],
  ] as const).map(([key, tag, subjects]): Template => ({
    key: `state-${key}`, board: 'State Board', tag, name: `Intermediate ${tag}`, other: 'Classes 11-12', classes: same(LAST, ['English', 'Telugu?', 'Hindi?', 'Sanskrit?', ...subjects]),
  })),
]

/** Names other boards and states use for the same class. */
export const OTHER_NAMES: Record<string, string> = {
  Nursery: 'Pre-Nursery, Balvatika 1', LKG: 'PP1, Lower Kindergarten, Balvatika 2', UKG: 'PP2, Upper Kindergarten, Balvatika 3',
  ...Object.fromEntries(['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th'].map((n, i) => [`Class ${i + 1}`, `Grade ${i + 1}, ${n} Standard`])),
}
