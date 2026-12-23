/**
 * Six made-up schools, each run differently, so that boards, fee styles and settings can all be tried.
 * shortcut: the dates belong to the year 2026-27. Move them on to use this in a later year.
 */

/** Playgroup -3, Nursery -2, LKG -1, UKG 0, then Class 1 to 12. */
export type Place = { level: number; course: string; className: string }
export type Fee = { name: string; applies: 'all' | 'new' | 'chosen'; for(p: Place): boolean; pay: [day: string, rupees: (p: Place) => number][]; share?: number }
export type Stop = [name: string, lat: number, lng: number, monthly: number]
export type Plan = {
  name: string; short: string; domain: string; pack: 'small' | 'medium' | 'large'; /** Left out, the usual ones of the pack. */ features?: string[]; reg: string; phone: string; address: string; city: string; colour: string; prefix: string
  courses: string[]; own?: { name: string; pass: number; classes: [string, string[]][] }
  sections(p: Place): number; size: [number, number]; settings: Record<string, unknown>; holidays?: [string, string, string][]
  periods: [start: string, minutes: number, count: number]
  fees: Fee[]; opening: number; salary: number; monthly: [string, string, number][]; once: [string, string, number, string][]
  /** The state each exam is in now. `open` has papers without marks. */
  exams: { name: string; weight: number; theory: number; internal: number; state: 'published' | 'part' | 'marks' | 'open' }[]
  areas: string[]; routes: { name: string; morning: string; evening: string; stops: Stop[] }[]; notices: string[]
}

const steps = (...list: [upTo: number, rupees: number][]) => (p: Place) => list.find(([n]) => p.level <= n)![1]
const always = () => true
const lab = (p: Place) => p.level >= 11 && /science|mpc|bipc/i.test(p.course)
const every = (months: string[], day: number, f: (p: Place) => number): Fee['pay'] => months.map((m) => [`${m}-${String(day).padStart(2, '0')}`, f])
const TEN = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']

export const HOLIDAYS: [string, string, string][] = [
  ['2026-06-01', '2026-06-11', 'Summer holidays'], ['2026-06-26', '2026-06-26', 'Muharram'], ['2026-08-15', '2026-08-15', 'Independence Day'], ['2026-09-04', '2026-09-04', 'Sri Krishna Janmashtami'], ['2026-09-14', '2026-09-14', 'Vinayaka Chavithi'],
  ['2026-10-02', '2026-10-02', 'Gandhi Jayanti'], ['2026-10-12', '2026-10-22', 'Dasara holidays'], ['2026-11-09', '2026-11-09', 'Deepavali'], ['2026-11-24', '2026-11-24', 'Guru Nanak Jayanti'], ['2026-12-25', '2026-12-26', 'Christmas'],
  ['2027-01-11', '2027-01-16', 'Sankranti holidays'], ['2027-01-26', '2027-01-26', 'Republic Day'], ['2027-03-22', '2027-03-22', 'Holi'],
]

export const PLANS: Plan[] = [
  {
    name: 'Greenfield Valley School', short: 'greenfield', domain: 'greenfield.test', pack: 'large', reg: 'CBSE/DEMO/3630001', phone: '040 5550 0110', address: 'Plot 42, Botanical Garden Road, Kondapur, Hyderabad 500084', city: 'Hyderabad', colour: '#4b775f', prefix: 'GV',
    courses: ['pre-primary', 'primary', 'middle', 'secondary', 'science', 'commerce'], sections: (p) => (p.level >= 11 ? 1 : 2), size: [22, 29], periods: ['08:40', 40, 8],
    settings: { receiptStyle: 'year', lateFee: 'once', lateFeeAmount: 200, lateFeeGrace: 10, lateFeeMax: 200, maxDiscount: 25, sessionsPerDay: 1, attendanceLateDays: 2, reportShows: ['marks', 'attendance', 'remarks', 'rank'], customFields: [{ id: 'own_house01', label: 'House' }] },
    fees: [
      { name: 'Tuition', applies: 'all', for: always, pay: every(['2026-06', '2026-09', '2026-12', '2027-03'], 10, steps([0, 14000], [5, 17500], [8, 20500], [10, 24000], [12, 29500])) },
      { name: 'Annual charges', applies: 'all', for: always, pay: [['2026-06-20', () => 8500]] },
      { name: 'Admission fee', applies: 'new', for: always, pay: [['2026-06-15', () => 25000]] },
      { name: 'Laboratory fee', applies: 'all', for: (p) => p.level === 9 || p.level === 10 || lab(p), pay: [['2026-07-15', steps([10, 3000], [12, 5500])]] },
      { name: 'Robotics club', applies: 'chosen', share: 0.2, for: (p) => p.level >= 4 && p.level <= 9, pay: [['2026-07-10', () => 3000], ['2026-11-10', () => 3000]] },
    ],
    opening: 1850000, salary: 1.25,
    monthly: [['Building loan', 'Bank loan account', 2850000], ['Electricity', 'Electricity Board', 68400], ['Diesel', 'Highway Fuel Station', 92500], ['Internet', 'Fibre Internet Services', 7080], ['Security', 'Safe Guard Services', 54000], ['Housekeeping', 'Clean Campus Services', 47500]],
    once: [['Furniture', 'Classic School Furniture', 186000, '2026-06-18'], ['Computers', 'Digital Point Computers', 342000, '2026-07-08'], ['Sports', 'Champion Sports', 58600, '2026-08-05'], ['Laboratory', 'Scientific Supplies', 96400, '2026-07-21'], ['Repairs', 'Prime Plumbing Works', 14250, '2026-11-17'], ['Printing', 'Sree Printers', 38750, '2026-10-05'], ['Events', 'Stage and Sound', 45000, '2026-11-14']],
    exams: [{ name: 'Periodic Test 1', weight: 10, theory: 40, internal: 0, state: 'published' }, { name: 'Half-yearly', weight: 40, theory: 80, internal: 20, state: 'published' }, { name: 'Periodic Test 2', weight: 10, theory: 40, internal: 0, state: 'part' }, { name: 'Annual exam', weight: 40, theory: 80, internal: 20, state: 'open' }],
    areas: ['Kondapur', 'Kothaguda', 'Gachibowli', 'Madhapur', 'Miyapur', 'Hafeezpet', 'Chandanagar', 'Lingampally', 'Tellapur', 'KPHB Colony', 'Nizampet', 'Bachupally', 'Pragathi Nagar', 'Manikonda', 'Narsingi', 'Kokapet'],
    routes: [
      { name: 'Route 1 Miyapur', morning: '07:20', evening: '15:40', stops: [['Lingampally', 17.487, 78.317, 2600], ['Chandanagar', 17.495, 78.327, 2400], ['Miyapur', 17.4965, 78.3573, 2100], ['Hafeezpet', 17.485, 78.36, 1800]] },
      { name: 'Route 2 Nizampet', morning: '07:05', evening: '15:40', stops: [['Bachupally', 17.544, 78.364, 3000], ['Pragathi Nagar', 17.523, 78.396, 2800], ['Nizampet', 17.518, 78.383, 2700], ['KPHB Colony', 17.4936, 78.399, 2300]] },
      { name: 'Route 3 Gachibowli', morning: '07:10', evening: '15:40', stops: [['Kokapet', 17.395, 78.338, 3000], ['Narsingi', 17.388, 78.357, 2900], ['Manikonda', 17.401, 78.376, 2600], ['Gachibowli', 17.4401, 78.3489, 2000]] },
      { name: 'Route 4 Tellapur', morning: '07:30', evening: '15:40', stops: [['Tellapur', 17.47, 78.285, 2700], ['Madhapur', 17.4485, 78.3908, 2000], ['Kothaguda', 17.46, 78.366, 1500]] },
    ],
    notices: ['The Annual Sports Meet is on 23 January. Students taking part must stay back for practice from 3:30 pm to 4:30 pm.', 'Half-yearly report cards are ready in the app. Please meet the class teacher on Saturday between 10 am and 1 pm if you wish to discuss them.', 'School is closed on 25 and 26 December for Christmas. Classes resume on Monday, 28 December.'],
  },
  {
    name: 'Maple Crest Academy', short: 'maplecrest', domain: 'maplecrest.test', pack: 'large', reg: 'CISCE/DEMO/TE118', phone: '040 5550 0120', address: '12 Lakeview Road, Sainikpuri, Secunderabad 500094', city: 'Secunderabad', colour: '#985a6d', prefix: 'MC',
    courses: ['icse-pre-primary', 'icse-primary', 'icse-middle', 'icse-secondary', 'isc-science', 'isc-commerce'], sections: () => 1, size: [21, 28], periods: ['08:15', 45, 8],
    settings: { receiptStyle: 'letter', weeklyOff: ['0', '6'], feePlan: 'term', lateFee: 'month', lateFeeAmount: 500, lateFeeGrace: 15, lateFeeMax: 2000, moneyApproval: 'admin', maxDiscount: 15, attendanceLateDays: 1, callDriver: 'no', textSize: 'normal' },
    fees: [
      { name: 'Tuition', applies: 'all', for: always, pay: every(['2026-06', '2026-11'], 15, steps([0, 38000], [5, 46000], [8, 54000], [10, 62000], [12, 71000])) },
      { name: 'Development fee', applies: 'all', for: always, pay: [['2026-06-15', () => 12000]] },
      { name: 'Admission fee', applies: 'new', for: always, pay: [['2026-06-10', () => 40000]] },
      { name: 'Board examination fee', applies: 'all', for: (p) => p.level === 10 || p.level === 12, pay: [['2026-10-30', steps([10, 3500], [12, 4200])]] },
      { name: 'Swimming', applies: 'chosen', share: 0.25, for: (p) => p.level >= 3 && p.level <= 10, pay: [['2026-07-15', () => 9000]] },
      { name: 'Piano lessons', applies: 'chosen', share: 0.08, for: (p) => p.level >= 2 && p.level <= 8, pay: [['2026-07-15', () => 6500], ['2026-11-30', () => 6500]] },
    ],
    opening: 2640000, salary: 1.4,
    monthly: [['Building loan', 'Bank loan account', 2600000], ['Electricity', 'Electricity Board', 81200], ['Diesel', 'City Fuel Station', 46800], ['Internet', 'Fibre Internet Services', 9440], ['Security', 'Eagle Security', 62000], ['Garden', 'Green Thumb Nursery', 12500]],
    once: [['Swimming pool', 'Blue Water Pool Services', 74000, '2026-06-22'], ['Library', 'Page Turners Book House', 128500, '2026-07-14'], ['Music', 'Melody Musicals', 64900, '2026-08-11'], ['Repairs', 'Modern Electricals', 21800, '2026-09-23'], ['Printing', 'Sree Printers', 29600, '2026-10-06']],
    exams: [{ name: 'First Term', weight: 30, theory: 80, internal: 20, state: 'published' }, { name: 'Second Term', weight: 30, theory: 80, internal: 20, state: 'part' }, { name: 'Final exam', weight: 40, theory: 80, internal: 20, state: 'open' }],
    areas: ['Sainikpuri', 'AS Rao Nagar', 'Malkajgiri', 'Tarnaka', 'Habsiguda', 'Marredpally', 'Trimulgherry', 'Bowenpally', 'Alwal'],
    routes: [
      { name: 'North route', morning: '07:00', evening: '15:10', stops: [['Bowenpally', 17.476, 78.479, 2800], ['Alwal', 17.502, 78.503, 2500], ['Trimulgherry', 17.472, 78.51, 2300], ['AS Rao Nagar', 17.48, 78.556, 1500]] },
      { name: 'South route', morning: '07:05', evening: '15:10', stops: [['Habsiguda', 17.417, 78.541, 2700], ['Tarnaka', 17.428, 78.538, 2500], ['Marredpally', 17.446, 78.508, 2400], ['Malkajgiri', 17.448, 78.527, 2100]] },
    ],
    notices: ['The Winter Concert is on 30 January at 5 pm in the main auditorium. Each family may bring two guests.', 'Second Term answer sheets are being given to students this week. Please check them and send them back signed.'],
  },
  {
    name: 'Navajyothi High School', short: 'navajyothi', domain: 'navajyothi.test', pack: 'medium', features: ['attendance', 'timetable', 'diary', 'fees', 'tests', 'exams', 'transport'], reg: 'TS/DEMO/36210', phone: '0870 555 0130', address: 'Near Clock Tower, Naimnagar, Hanamkonda 506001', city: 'Hanamkonda', colour: '#965f45', prefix: 'NJ',
    courses: ['state-pre-primary', 'state-primary', 'state-middle', 'state-secondary'], sections: (p) => (p.level >= 6 ? 2 : 1), size: [26, 34], periods: ['09:15', 40, 8],
    settings: { feePlan: 'monthly', exitNeedsFees: 'yes', moneyApproval: 'everyone', entryLateDays: 31, busPartMonth: 'half', font: 'mukta', textSize: 'large' },
    fees: [
      { name: 'Monthly fee', applies: 'all', for: always, pay: every(TEN, 10, steps([0, 900], [5, 1200], [7, 1500], [10, 1900])) },
      { name: 'Examination fee', applies: 'all', for: (p) => p.level >= 1, pay: [['2026-09-25', () => 350], ['2027-02-15', () => 350]] },
      { name: 'Admission fee', applies: 'new', for: always, pay: [['2026-06-15', () => 1500]] },
      { name: 'Books and uniform', applies: 'chosen', share: 0.7, for: always, pay: [['2026-06-20', steps([0, 1800], [5, 2800], [10, 3600])]] },
      { name: 'SSC special classes', applies: 'all', for: (p) => p.level === 10, pay: [['2026-11-15', () => 1500]] },
    ],
    opening: 215000, salary: 0.62,
    monthly: [['Building rent', 'Building owner', 65000], ['Electricity', 'Electricity Board', 14200], ['Diesel', 'Kakatiya Fuel Station', 28600], ['Internet', 'Local Cable Internet', 1180]],
    once: [['Books', 'Vidyarthi Book Centre', 214000, '2026-06-09'], ['Furniture', 'Local Carpenter Works', 38500, '2026-06-24'], ['Repairs', 'Sai Electricals', 6400, '2026-08-19'], ['Printing', 'Balaji Offset Printers', 17800, '2026-09-22'], ['Sports', 'Champion Sports', 12400, '2026-11-12']],
    exams: [{ name: 'Formative Assessment 1', weight: 10, theory: 20, internal: 30, state: 'published' }, { name: 'Summative Assessment 1', weight: 30, theory: 80, internal: 20, state: 'published' }, { name: 'Formative Assessment 2', weight: 10, theory: 20, internal: 30, state: 'marks' }, { name: 'Summative Assessment 2', weight: 50, theory: 80, internal: 20, state: 'open' }],
    areas: ['Naimnagar', 'Subedari', 'Kakaji Colony', 'Hunter Road', 'Waddepally', 'Kazipet'],
    routes: [
      { name: 'Kazipet route', morning: '08:10', evening: '16:45', stops: [['Kazipet', 17.975, 79.5, 800], ['Waddepally', 17.992, 79.53, 650], ['Subedari', 18.001, 79.548, 500]] },
      { name: 'Hunter Road route', morning: '08:20', evening: '16:45', stops: [['Hunter Road', 17.986, 79.57, 700], ['Kakaji Colony', 18.004, 79.565, 550]] },
    ],
    notices: ['Special classes for Class 10 are held every day from 4:30 pm to 5:30 pm until the board exams.', 'Please pay the December fee before the Christmas holidays.'],
  },
  {
    name: 'Akshara Junior College', short: 'akshara', domain: 'akshara.test', pack: 'large', features: ['attendance', 'timetable', 'diary', 'fees', 'tests', 'exams'], reg: 'TSBIE/DEMO/20417', phone: '0878 555 0140', address: 'Mukarampura Main Road, Karimnagar 505001', city: 'Karimnagar', colour: '#5c6a8a', prefix: 'AJ',
    courses: ['state-mpc', 'state-bipc', 'state-mec', 'state-cec'], sections: (p) => (/mpc/.test(p.course) ? 2 : 1), size: [28, 38], periods: ['09:00', 50, 7],
    settings: { sessionsPerDay: 2, lowAttendance: 75, feePlan: 'quarterly', joinMidYear: 'all', receiptStyle: 'letter', maxDiscount: 40, studentsWrite: 'yes', menu: 'tint' },
    fees: [
      { name: 'College fee', applies: 'all', for: always, pay: every(['2026-06', '2026-09', '2026-12'], 20, (p) => (/bipc/.test(p.course) ? 19000 : /mpc/.test(p.course) ? 18000 : /mec/.test(p.course) ? 14000 : 12000)) },
      { name: 'Admission fee', applies: 'new', for: always, pay: [['2026-06-15', () => 2000]] },
      { name: 'Laboratory fee', applies: 'all', for: lab, pay: [['2026-07-20', () => 2500]] },
      { name: 'Entrance coaching', applies: 'chosen', share: 0.5, for: lab, pay: [['2026-07-05', () => 15000], ['2026-11-05', () => 15000]] },
      { name: 'Hostel', applies: 'chosen', share: 0.3, for: always, pay: every(['2026-06', '2026-10', '2027-01'], 25, () => 22000) },
    ],
    opening: 960000, salary: 1.1,
    monthly: [['Building rent', 'Building owner', 640000], ['Electricity', 'Electricity Board', 36700], ['Hostel groceries', 'Sri Venkateswara Traders', 186000], ['Internet', 'Fibre Internet Services', 4720], ['Security', 'Safe Guard Services', 28000]],
    once: [['Laboratory', 'Scientific Supplies', 148000, '2026-07-02'], ['Library', 'Competition Book House', 86000, '2026-07-18'], ['Hostel', 'Comfort Beds and Mattresses', 125000, '2026-06-19'], ['Repairs', 'Prime Plumbing Works', 18900, '2026-10-28']],
    exams: [{ name: 'Unit Test 1', weight: 10, theory: 50, internal: 0, state: 'published' }, { name: 'Quarterly exam', weight: 20, theory: 100, internal: 0, state: 'published' }, { name: 'Half-yearly exam', weight: 30, theory: 100, internal: 0, state: 'part' }, { name: 'Pre-final exam', weight: 40, theory: 100, internal: 0, state: 'open' }],
    areas: ['Mukarampura', 'Mankammathota', 'Kothirampur', 'Vavilalapalli', 'Jyothinagar', 'Rekurthi'], routes: [],
    notices: ['Practical exams for second year science students begin on 1 February. Complete your record books before 20 January.', 'Hostel students may leave for the Christmas holidays only with a parent or guardian.'],
  },
  {
    name: 'Little Sparrows Preschool', short: 'sparrows', domain: 'sparrows.test', pack: 'small', reg: 'DEMO/PRE/077', phone: '0846 555 0150', address: '4-2-118, Vinayak Nagar, Nizamabad 503001', city: 'Nizamabad', colour: '#74639a', prefix: 'LS',
    courses: [], own: { name: 'Play and Learn', pass: 35, classes: [['Playgroup', ['Free Play', 'Rhymes and Stories', 'Colours and Shapes']], ['Nursery', ['Rhymes and Stories', 'Numbers', 'Colouring', 'Outdoor Play']], ['LKG', ['English', 'Numbers', 'Telugu', 'Drawing', 'Outdoor Play']], ['UKG', ['English', 'Numbers', 'Telugu', 'Environment', 'Drawing', 'Outdoor Play']]] },
    sections: () => 1, size: [11, 17], periods: ['09:30', 35, 5],
    settings: { weeklyOff: ['0', '6'], font: 'nunito', textSize: 'large', lowAttendance: 0, admissionHidden: ['pen', 'apaar', 'aadhaarLast4', 'caste', 'religion', 'previousSchool', 'previousTc', 'previousClass', 'previousBoard', 'previousAddress'] },
    fees: [
      { name: 'Monthly fee', applies: 'all', for: always, pay: every(TEN, 5, steps([-2, 2200], [0, 2600])) },
      { name: 'Admission and activity kit', applies: 'new', for: always, pay: [['2026-06-10', () => 4500]] },
      { name: 'Day care', applies: 'chosen', share: 0.35, for: always, pay: every(TEN, 5, () => 1800) },
    ],
    opening: 84000, salary: 0.5, monthly: [['Building rent', 'Building owner', 22000], ['Electricity', 'Electricity Board', 3850], ['Snacks', 'Fresh Bakery', 6400]],
    once: [['Toys', 'Happy Kids Toys', 34500, '2026-06-12'], ['Painting', 'Rainbow Painters', 18000, '2026-06-05']],
    exams: [], areas: ['Vinayak Nagar', 'Khaleelwadi', 'Subhash Nagar', 'Pragathi Nagar'], routes: [],
    notices: ['Red Day is on Tuesday. Please send your child in red clothes, with one red fruit.'],
  },
  {
    name: 'Vidya Vikas Model School', short: 'vidyavikas', domain: 'vidyavikas.test', pack: 'large', reg: 'TS/DEMO/28841', phone: '08742 55 0160', address: 'Wyra Road, Khammam 507001', city: 'Khammam', colour: '#3f777c', prefix: 'VV',
    // Two boards under one roof, with a different fee for each.
    courses: ['pre-primary', 'primary', 'middle', 'state-primary', 'state-middle', 'state-secondary'], sections: () => 1, size: [15, 22], periods: ['09:00', 40, 8],
    settings: { feePlan: 'yearly', receiptStyle: 'plain', lateFee: 'day', lateFeeAmount: 10, lateFeeGrace: 30, lateFeeMax: 600, icons: 'solid', joinMidYear: 'rest' },
    fees: [
      { name: 'Yearly fee', applies: 'all', for: (p) => !p.course.startsWith('state'), pay: [['2026-06-30', steps([0, 24000], [5, 32000], [8, 38000])]] },
      { name: 'Tuition', applies: 'all', for: (p) => p.course.startsWith('state'), pay: every(['2026-06', '2026-08', '2026-11', '2027-02'], 15, steps([5, 5200], [7, 6100], [10, 7400])) },
      { name: 'Admission fee', applies: 'new', for: always, pay: [['2026-06-15', () => 5000]] },
      { name: 'Smart class', applies: 'all', for: (p) => p.level >= 1, pay: [['2026-07-31', () => 1200]] },
      { name: 'Karate', applies: 'chosen', share: 0.15, for: (p) => p.level >= 3, pay: [['2026-08-10', () => 2400]] },
    ],
    opening: 430000, salary: 0.78, monthly: [['Electricity', 'Electricity Board', 21600], ['Diesel', 'Wyra Road Fuel Station', 19800], ['Internet', 'Local Cable Internet', 1770], ['Housekeeping', 'Clean Campus Services', 16000]],
    once: [['Smart boards', 'Digital Point Computers', 265000, '2026-07-10'], ['Painting', 'Rainbow Painters', 72000, '2026-06-06'], ['Repairs', 'Sai Electricals', 9300, '2026-10-26'], ['Events', 'Stage and Sound', 18500, '2026-11-14']],
    exams: [{ name: 'Term 1', weight: 50, theory: 80, internal: 20, state: 'published' }, { name: 'Term 2', weight: 50, theory: 80, internal: 20, state: 'open' }],
    areas: ['Wyra Road', 'Mamillagudem', 'Burhanpuram', 'Khanapuram Haveli', 'Raparthi Nagar'],
    routes: [{ name: 'Town route', morning: '08:00', evening: '16:20', stops: [['Khanapuram Haveli', 17.269, 80.162, 1100], ['Raparthi Nagar', 17.256, 80.16, 900], ['Burhanpuram', 17.242, 80.153, 900], ['Mamillagudem', 17.254, 80.148, 700]] }],
    notices: ['The science exhibition is on 9 January. Students of Classes 6 to 10 can give their project names to the science teacher.'],
  },
]
