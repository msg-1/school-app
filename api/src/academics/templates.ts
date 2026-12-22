/** Ready-made CBSE classes and subjects. A school can rename, add or remove anything after adding one. "?" marks an elective. */
type Template = { key: string; name: string; classes: { name: string; subjects: string[] }[] }

const same = (names: string[], subjects: string[]) => names.map((name) => ({ name, subjects }))
const EARLY = ['Language and Literacy', 'Numbers and Thinking', 'Physical Development', 'Social and Emotional Development', 'Art and Music']
const GAMES = 'Health and Physical Education'

export const TEMPLATES: Template[] = [
  { key: 'pre-primary', name: 'Pre-Primary', classes: same(['Nursery', 'LKG', 'UKG'], EARLY) },
  {
    key: 'primary',
    name: 'Primary',
    classes: [
      ...same(['Class 1', 'Class 2'], ['English', 'Mathematics', 'Hindi?', 'Telugu?', 'Art Education', GAMES]),
      ...same(['Class 3', 'Class 4', 'Class 5'], ['English', 'Mathematics', 'Hindi?', 'Telugu?', 'The World Around Us', 'Art Education', GAMES]),
    ],
  },
  {
    key: 'middle',
    name: 'Middle School',
    classes: same(['Class 6', 'Class 7', 'Class 8'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', 'Vocational Education', 'Art Education', GAMES]),
  },
  {
    key: 'secondary',
    name: 'Secondary',
    classes: same(['Class 9', 'Class 10'], ['English', 'Hindi?', 'Telugu?', 'Sanskrit?', 'Mathematics', 'Science', 'Social Science', 'Information Technology?', GAMES]),
  },
  {
    key: 'science',
    name: 'Senior Secondary Science',
    classes: same(['Class 11', 'Class 12'], ['English', 'Physics', 'Chemistry', 'Mathematics?', 'Biology?', 'Computer Science?', 'Physical Education?']),
  },
  {
    key: 'commerce',
    name: 'Senior Secondary Commerce',
    classes: same(['Class 11', 'Class 12'], ['English', 'Accountancy', 'Business Studies', 'Economics', 'Mathematics?', 'Informatics Practices?', 'Physical Education?']),
  },
  {
    key: 'humanities',
    name: 'Senior Secondary Humanities',
    classes: same(['Class 11', 'Class 12'], ['English', 'History', 'Political Science', 'Geography?', 'Economics?', 'Psychology?', 'Sociology?', 'Physical Education?']),
  },
]
