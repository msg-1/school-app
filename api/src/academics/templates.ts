/** Ready-made CBSE classes and subjects. A school can rename, add or remove anything after adding one. "?" marks an elective. */
type Template = { key: string; name: string; other: string; classes: { name: string; subjects: string[] }[] }

const same = (names: string[], subjects: string[]) => names.map((name) => ({ name, subjects }))
const EARLY = ['Language and Literacy', 'Numbers and Thinking', 'Physical Development', 'Social and Emotional Development', 'Art and Music']
const GAMES = 'Health and Physical Education'

export const TEMPLATES: Template[] = [
  { key: 'pre-primary', name: 'Pre-Primary', other: 'Kindergarten, KG', classes: same(['Nursery', 'LKG', 'UKG'], EARLY) },
  {
    key: 'primary',
    name: 'Primary',
    other: 'Lower Primary, Classes 1-5',
    classes: [
      ...same(['Class 1', 'Class 2'], ['English', 'Mathematics', 'Hindi?', 'Telugu?', 'Art Education', GAMES]),
      ...same(['Class 3', 'Class 4', 'Class 5'], ['English', 'Mathematics', 'Hindi?', 'Telugu?', 'The World Around Us', 'Art Education', GAMES]),
    ],
  },
  {
    key: 'middle',
    name: 'Middle School',
    other: 'Upper Primary, Classes 6-8',
    classes: same(['Class 6', 'Class 7', 'Class 8'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', 'Vocational Education', 'Art Education', GAMES]),
  },
  {
    key: 'secondary',
    name: 'Secondary',
    other: 'High School, Classes 9-10',
    classes: same(['Class 9', 'Class 10'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', 'Information Technology?', GAMES]),
  },
  {
    key: 'science',
    name: 'Senior Secondary Science',
    other: '10+2 Science, Classes 11-12',
    classes: same(['Class 11', 'Class 12'], ['English', 'Physics', 'Chemistry', 'Mathematics?', 'Biology?', 'Computer Science?', 'Physical Education?']),
  },
  {
    key: 'commerce',
    name: 'Senior Secondary Commerce',
    other: '10+2 Commerce, Classes 11-12',
    classes: same(['Class 11', 'Class 12'], ['English', 'Accountancy', 'Business Studies', 'Economics', 'Mathematics?', 'Informatics Practices?', 'Physical Education?']),
  },
  {
    key: 'humanities',
    name: 'Senior Secondary Humanities',
    other: '10+2 Arts, Classes 11-12',
    classes: same(['Class 11', 'Class 12'], ['English', 'History', 'Political Science', 'Geography?', 'Economics?', 'Psychology?', 'Sociology?', 'Physical Education?']),
  },
]

/** Names other boards and states use for the same class. */
export const OTHER_NAMES: Record<string, string> = {
  Nursery: 'Pre-Nursery, Balvatika 1', LKG: 'PP1, Lower Kindergarten, Balvatika 2', UKG: 'PP2, Upper Kindergarten, Balvatika 3',
  ...Object.fromEntries(['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th'].map((n, i) => [`Class ${i + 1}`, `Grade ${i + 1}, ${n} Standard`])),
}
