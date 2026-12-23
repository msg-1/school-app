/** Made-up people for the sample schools. Every name is put together by chance from common first and last names. */

export type Rng = { next(): number; int(min: number, max: number): number; pick<T>(list: readonly T[]): T; chance(p: number): boolean; shuffle<T>(list: readonly T[]): T[] }

/** The same start gives nearly the same schools each time. Work done several at a time can change small details. */
export function rng(seed: number): Rng {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  return {
    next, int, pick: (list) => list[int(0, list.length - 1)]!, chance: (p) => next() < p,
    shuffle: (list) => { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const j = int(0, i); [l[i], l[j]] = [l[j]!, l[i]!] } return l },
  }
}

const words = (s: string) => s.split(' ')
/** Names that go together. The number is how many families in a hundred. */
const GROUPS = [
  { share: 68, boys: words('Aarav Advaith Aditya Akhil Anirudh Arjun Ashrith Bhargav Charan Chaitanya Deepak Dhruv Eshwar Ganesh Harsha Hemanth Ishaan Karthik Krishna Lokesh Manideep Manoj Nihal Nikhil Pranav Praneeth Rahul Rakesh Rithvik Rohith Sai Sathvik Shashank Siddharth Srikar Sumanth Tarun Tejas Uday Varun Vignesh Vihaan Vishnu Yashwanth'), girls: words('Aadhya Akshara Akshitha Amulya Ananya Anjali Bhavya Chaitra Deepika Divya Gayathri Harika Harshitha Ishita Jahnavi Kavya Keerthana Lahari Lasya Likitha Manasa Meghana Mounika Nandini Navya Nithya Pallavi Pranavi Pravalika Ramya Rishika Sahasra Sahithi Samhitha Sanjana Shreya Sindhu Sneha Spoorthi Sravani Srija Tejaswini Vaishnavi Varshini Yamini'), last: words('Reddy Rao Goud Kumar Sharma Varma Naidu Chary Yadav Patel Mudiraj Gupta Prasad Raju Murthy Chowdary Nayak Setty Vemula Kandula Bandari Gaddam Thota Pasula Boddu Mamidi Kolluri Gundla Peddi Nalla'), men: words('Ramesh Suresh Srinivas Venkatesh Rajesh Mahender Ravinder Narsimha Prabhakar Satish Naresh Anil Vijay Sridhar Kishore Raghu Shankar Mohan Praveen Chandra Sekhar Madhusudhan Bhaskar Upender'), women: words('Lakshmi Padma Sunitha Swapna Radha Madhavi Kavitha Sujatha Anitha Sridevi Jyothi Rajitha Shobha Vani Saritha Latha Aruna Vijaya Renuka Haritha Swathi Uma Geetha Bhagya') },
  { share: 14, boys: words('Aamir Abdul Adnan Arham Faizan Farhan Hamza Ibrahim Imran Irfan Junaid Mohammed Omar Rayyan Rizwan Saif Sameer Zaid'), girls: words('Aaliya Afreen Amina Ayesha Bushra Fatima Hafsa Iqra Mariam Nida Rabia Sana Sania Shifa Sumaiya Zainab Zoya'), last: words('Khan Shaik Ahmed Syed Mirza Pasha Hussain Begum Ali Siddiqui Ansari Baig'), men: words('Mahmood Yousuf Khaja Nadeem Waseem Arif Shoaib Saleem Kareem Rafiq'), women: words('Shabana Nazia Rehana Tasneem Farzana Yasmeen Parveen Asma Noorjahan Salma') },
  { share: 9, boys: words('Aaron Abhishek Daniel David Joel John Jonathan Joseph Mark Nathan Paul Philip Samuel Stephen Timothy'), girls: words('Angel Blessy Catherine Deborah Esther Grace Hannah Jessica Mary Mercy Priscilla Rebecca Ruth Sharon Sarah'), last: words('Paul John Thomas Joseph Raj Babu Prakash Mathew Samuel David Kumar Simon'), men: words('Prabhu Vinod Sunil Santhosh Wilson Robert Solomon Moses Peter Anand'), women: words('Sheela Mary Susan Suneetha Vimala Elizabeth Pushpa Sumathi Rachel Jaya') },
  { share: 9, boys: words('Aman Ankit Aryan Harsh Kunal Mayank Parth Raghav Rohan Shaurya Utkarsh Vivaan Yash'), girls: words('Aarohi Anushka Avni Diya Isha Khushi Kritika Myra Pihu Riya Saanvi Tanvi Trisha'), last: words('Agarwal Jain Mehta Singh Verma Mishra Joshi Shah Bansal Tiwari Pandey Das Banerjee Nair Iyer'), men: words('Sanjay Manish Rakesh Pankaj Vikas Dinesh Alok Nitin Hemant Ashok'), women: words('Neha Pooja Rekha Seema Priya Nisha Sunita Ritu Archana Meena') },
]
const JOBS_MEN = ['Software engineer', 'Farmer', 'Business', 'Government employee', 'Bank employee', 'Auto driver', 'Electrician', 'Shop owner', 'Private employee', 'Lecturer', 'Contractor', 'Mechanic', 'Doctor', 'Civil engineer', 'Medical representative', 'Lorry driver', 'Tailor', 'Accountant']
const JOBS_WOMEN = ['Homemaker', 'Homemaker', 'Homemaker', 'Homemaker', 'Teacher', 'Nurse', 'Software engineer', 'Tailor', 'Bank employee', 'Government employee', 'Shop owner', 'Private employee', 'Beautician']
const STREETS = ['Road No. 2', 'Road No. 5', 'Street No. 4', 'Street No. 9', 'Main Road', 'Temple Street', 'Park Road', 'Lane 3', 'Phase 2', 'Near Community Hall', 'Behind Water Tank', 'Bus Stop Road']

export type Family = { last: string; father: string; mother: string; fatherJob: string; motherJob: string; phone: string; address: string; area: string; group: (typeof GROUPS)[number] }

const groupOf = (r: Rng) => { let n = r.int(1, 100); return GROUPS.find((g) => (n -= g.share) <= 0) ?? GROUPS[0]! }

export function family(r: Rng, phone: string, area: string, city: string): Family {
  const group = groupOf(r)
  const last = r.pick(group.last)
  const [father, mother] = [r.pick(group.men), r.pick(group.women)]
  return {
    group, last, father: `${father} ${last}`, mother, fatherJob: r.pick(JOBS_MEN), motherJob: r.pick(JOBS_WOMEN), phone, area,
    address: `H.No. ${r.int(1, 12)}-${r.int(1, 99)}${r.chance(0.4) ? `/${r.int(1, 30)}` : ''}, ${r.pick(STREETS)}, ${area}, ${city}`,
  }
}
export const child = (r: Rng, f: Family) => { const girl = r.chance(0.48); return { firstName: r.pick(girl ? f.group.girls : f.group.boys), lastName: f.last, gender: girl ? 'Girl' : 'Boy' } }
export function worker(r: Rng, woman = r.chance(0.68)) {
  const g = groupOf(r)
  return { firstName: r.pick(woman ? g.women : g.men), lastName: r.pick(g.last) }
}
