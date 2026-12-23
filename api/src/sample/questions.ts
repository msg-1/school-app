/** Question banks for the sample schools: subject, the classes it suits, a chapter, and its questions. The first option is the right one; the script mixes the order. */
type Q = [question: string, options: string[], marks?: number]
export const BANKS: { subject: RegExp; from: number; to: number; chapter: string; questions: Q[] }[] = [
  { subject: /^Mathematics$/, from: 6, to: 7, chapter: 'Fractions and Decimals', questions: [
    ['What is 1/2 + 1/4?', ['3/4', '2/6', '1/6', '2/4']], ['Which fraction is equal to 0.25?', ['1/4', '1/2', '2/5', '1/5']], ['What is 0.7 + 0.35?', ['1.05', '0.42', '1.5', '0.105'], 2],
    ['Which is the largest?', ['0.9', '0.45', '0.089', '0.405']], ['What is 3/5 of 40?', ['24', '15', '30', '12'], 2], ['How many quarters make 2 wholes?', ['8', '4', '6', '2']],
  ] },
  { subject: /^Mathematics$/, from: 8, to: 10, chapter: 'Algebra', questions: [
    ['If 3x + 5 = 20, what is x?', ['5', '15', '8', '25/3']], ['What is (a + b)²?', ['a² + 2ab + b²', 'a² + b²', 'a² − 2ab + b²', '2a + 2b']], ['What are the roots of x² − 5x + 6 = 0?', ['2 and 3', '1 and 6', '−2 and −3', '5 and 6'], 2],
    ['What is the value of 2⁵?', ['32', '10', '25', '64']], ['Factorise x² − 9.', ['(x − 3)(x + 3)', '(x − 3)²', '(x + 3)²', '(x − 9)(x + 1)'], 2], ['If 2x − 7 = 9, what is x?', ['8', '1', '16', '2']],
  ] },
  { subject: /^Mathematics$/, from: 11, to: 12, chapter: 'Trigonometry and Calculus', questions: [
    ['What is sin²θ + cos²θ?', ['1', '0', 'tan²θ', '2']], ['What is the derivative of x³?', ['3x²', 'x²', '3x', 'x⁴/4']], ['What is the value of sin 30°?', ['1/2', '√3/2', '1', '1/√2']],
    ['What is ∫ 2x dx?', ['x² + C', '2 + C', '2x² + C', 'x + C'], 2], ['What is the derivative of sin x?', ['cos x', '−cos x', 'tan x', '−sin x']],
  ] },
  { subject: /^(General )?Science$/, from: 6, to: 8, chapter: 'Living Things and Materials', questions: [
    ['Which part of a plant makes its food?', ['Leaf', 'Root', 'Stem', 'Flower']], ['Which gas do plants take in to make food?', ['Carbon dioxide', 'Oxygen', 'Nitrogen', 'Hydrogen']], ['Which of these is a good conductor of electricity?', ['Copper', 'Wood', 'Rubber', 'Glass']],
    ['Lack of which vitamin causes scurvy?', ['Vitamin C', 'Vitamin A', 'Vitamin D', 'Vitamin K'], 2], ['What is the change of a liquid into a gas called?', ['Evaporation', 'Condensation', 'Freezing', 'Melting']],
  ] },
  { subject: /^Science$/, from: 9, to: 10, chapter: 'Motion and Matter', questions: [
    ['What is the SI unit of force?', ['Newton', 'Joule', 'Watt', 'Pascal']], ['What is the chemical formula of common salt?', ['NaCl', 'KCl', 'NaOH', 'HCl']], ['Which part of the cell is called its powerhouse?', ['Mitochondria', 'Nucleus', 'Ribosome', 'Vacuole']],
    ['A car covers 100 km in 2 hours. What is its average speed?', ['50 km/h', '200 km/h', '25 km/h', '100 km/h'], 2], ['What is the pH of a neutral solution?', ['7', '0', '14', '1']],
  ] },
  { subject: /^(Physics|Physical Science)$/, from: 6, to: 10, chapter: 'Light and Electricity', questions: [
    ['What is the SI unit of electric current?', ['Ampere', 'Volt', 'Ohm', 'Watt']], ['Which mirror do drivers use to see the traffic behind them?', ['Convex mirror', 'Concave mirror', 'Plane glass', 'Convex lens']], ['What does Ohm’s law say?', ['V = IR', 'P = VI²', 'F = ma', 'E = mc'], 2],
    ['How does light travel in one medium?', ['In a straight line', 'In a circle', 'In a curve', 'It does not travel']], ['What instrument measures electric current?', ['Ammeter', 'Voltmeter', 'Thermometer', 'Barometer']],
  ] },
  { subject: /^Physics$/, from: 11, to: 12, chapter: 'Laws of Motion', questions: [
    ['Which law explains why passengers lean forward when a bus stops suddenly?', ['Newton’s first law', 'Newton’s third law', 'Law of gravitation', 'Hooke’s law']], ['What is the dimensional formula of force?', ['MLT⁻²', 'ML²T⁻²', 'MLT⁻¹', 'ML⁻¹T⁻²'], 2], ['A 2 kg body accelerates at 3 m/s². What is the net force on it?', ['6 N', '1.5 N', '5 N', '9 N'], 2],
    ['What is the rate of change of momentum equal to?', ['Net force', 'Work', 'Power', 'Energy']], ['What is the unit of power?', ['Watt', 'Joule', 'Newton', 'Pascal']],
  ] },
  { subject: /^Chemistry$/, from: 6, to: 12, chapter: 'Atoms and Elements', questions: [
    ['What is the atomic number of carbon?', ['6', '12', '8', '14']], ['What is the symbol of sodium?', ['Na', 'S', 'So', 'N']], ['Which particle has a negative charge?', ['Electron', 'Proton', 'Neutron', 'Nucleus']],
    ['Which is a noble gas?', ['Neon', 'Nitrogen', 'Oxygen', 'Chlorine']], ['What type of bond is in common salt?', ['Ionic', 'Covalent', 'Metallic', 'Hydrogen'], 2],
  ] },
  { subject: /^(Biology|Biological Science|Zoology)$/, from: 6, to: 12, chapter: 'The Human Body', questions: [
    ['How many chambers does the human heart have?', ['4', '2', '3', '5']], ['Which blood cells carry oxygen?', ['Red blood cells', 'White blood cells', 'Platelets', 'Plasma cells']], ['Which organ filters the blood and makes urine?', ['Kidney', 'Liver', 'Lung', 'Stomach']],
    ['Which hormone controls the sugar in blood?', ['Insulin', 'Adrenaline', 'Thyroxine', 'Oestrogen'], 2], ['What is the largest organ of the human body?', ['Skin', 'Liver', 'Brain', 'Heart']],
  ] },
  { subject: /^(Social Science|Social Studies|History and Civics)$/, from: 6, to: 10, chapter: 'India: History and Constitution', questions: [
    ['In which year did India become independent?', ['1947', '1950', '1942', '1935']], ['When did the Constitution of India come into force?', ['26 January 1950', '15 August 1947', '26 November 1949', '2 October 1950'], 2], ['Who chaired the committee that drafted the Constitution?', ['Dr. B. R. Ambedkar', 'Jawaharlal Nehru', 'Sardar Patel', 'Rajendra Prasad']],
    ['Who led the Salt March in 1930?', ['Mahatma Gandhi', 'Subhas Chandra Bose', 'Bhagat Singh', 'Lala Lajpat Rai']], ['What is the lower house of Parliament called?', ['Lok Sabha', 'Rajya Sabha', 'Vidhan Sabha', 'Gram Sabha']],
  ] },
  { subject: /^English( Language)?$/, from: 6, to: 12, chapter: 'Grammar', questions: [
    ['Choose the right word: She ___ to school every day.', ['goes', 'go', 'going', 'gone']], ['What is the plural of “child”?', ['Children', 'Childs', 'Childrens', 'Childes']], ['Which word is an adjective?', ['Beautiful', 'Quickly', 'Run', 'Garden']],
    ['What is the opposite of “ancient”?', ['Modern', 'Old', 'Historic', 'Large']], ['Change to the passive voice: “Ravi wrote a letter.”', ['A letter was written by Ravi.', 'A letter is written by Ravi.', 'Ravi was written a letter.', 'A letter has written Ravi.'], 2],
  ] },
]
