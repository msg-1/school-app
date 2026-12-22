/** The boards with ready-made classes, in the order that School settings shows them. To add a board, name it here and add its templates below. */
export const BOARDS = ['CBSE', 'ICSE', 'State Board'] as const

/**
 * Ready-made classes and subjects. A school can rename, add or remove anything after adding one. "?" marks an elective.
 * `tag` goes after a class name that the school already has, so two boards never both have a "Class 1 A".
 */
type Template = { key: string; board: (typeof BOARDS)[number]; tag: string; name: string; other: string; classes: { name: string; subjects: string[] }[] }

const same = (names: string[], subjects: string[]) => names.map((name) => ({ name, subjects }))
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
    classes: same(['Class 9', 'Class 10'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', 'Information Technology?', GAMES]),
  },
  {
    key: 'science',
    board: 'CBSE',
    tag: 'Science',
    name: 'Senior Secondary Science',
    other: '10+2 Science, Classes 11-12',
    classes: same(LAST, ['English', 'Physics', 'Chemistry', 'Mathematics?', 'Biology?', 'Computer Science?', 'Physical Education?']),
  },
  {
    key: 'commerce',
    board: 'CBSE',
    tag: 'Commerce',
    name: 'Senior Secondary Commerce',
    other: '10+2 Commerce, Classes 11-12',
    classes: same(LAST, ['English', 'Accountancy', 'Business Studies', 'Economics', 'Mathematics?', 'Informatics Practices?', 'Physical Education?']),
  },
  {
    key: 'humanities',
    board: 'CBSE',
    tag: 'Humanities',
    name: 'Senior Secondary Humanities',
    other: '10+2 Arts, Classes 11-12',
    classes: same(LAST, ['English', 'History', 'Political Science', 'Geography?', 'Economics?', 'Psychology?', 'Sociology?', 'Physical Education?']),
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
    classes: same(['Class 9', 'Class 10'], ['English Language', 'Literature in English', 'Hindi?', 'Telugu?', 'History and Civics', 'Geography', 'Mathematics', 'Physics?', 'Chemistry?', 'Biology?', 'Economics?', 'Commercial Studies?', 'Computer Applications?', 'Physical Education?']),
  },
  {
    key: 'isc-science',
    board: 'ICSE',
    tag: 'ISC Science',
    name: 'ISC Science',
    other: '10+2 Science, Classes 11-12',
    classes: same(LAST, ['English', 'Physics', 'Chemistry', 'Mathematics?', 'Biology?', 'Computer Science?', 'Physical Education?']),
  },
  {
    key: 'isc-commerce',
    board: 'ICSE',
    tag: 'ISC Commerce',
    name: 'ISC Commerce',
    other: '10+2 Commerce, Classes 11-12',
    classes: same(LAST, ['English', 'Accounts', 'Commerce', 'Economics', 'Mathematics?', 'Computer Science?', 'Physical Education?']),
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
    classes: same(['Class 8', 'Class 9', 'Class 10'], ['Telugu?', 'Hindi?', 'English', 'Mathematics', 'Physical Science', 'Biological Science', 'Social Studies', 'Physical Education']),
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
