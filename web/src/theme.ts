import '@fontsource-variable/lexend'
import '@fontsource-variable/nunito'
import '@fontsource/mukta/400.css'
import '@fontsource/mukta/500.css'
import '@fontsource/mukta/700.css'
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/700.css'
import { Award, Banknote, BellRing, BookMarked, BookOpen, Building2, Bus, CalendarCheck, CalendarDays, CalendarRange, Clock, ClipboardList, FilePenLine, GraduationCap, HandCoins, House, LayoutGrid, type LucideIcon, MessageSquare, Network, Palette, ReceiptIndianRupee, Route, School, ScrollText, Settings, ShieldCheck, SlidersHorizontal, UserCheck, UserPlus, Users, UsersRound } from 'lucide-react'
import type { Me } from './api'

/**
 * How the app looks. Change it here, and every page follows.
 * Icons come from Lucide. Find more at https://lucide.dev/icons, add the name to the list above, and use it below.
 */

/** Each colour is strong for a filled icon, and pale for the space behind one. White must stay readable on the strong one. */
const TONES = {
  blue: ['#2563eb', '#dfe9ff'],
  indigo: ['#4f46e5', '#e6e5ff'],
  purple: ['#8b32d9', '#f1e3ff'],
  pink: ['#d0246f', '#ffe1ee'],
  red: ['#d62828', '#ffe2e0'],
  orange: ['#d4540b', '#ffe8d8'],
  amber: ['#a86400', '#ffefc9'],
  green: ['#178443', '#daf5e3'],
  teal: ['#0b7f7a', '#d5f4f1'],
  sky: ['#0a78b5', '#d9f0fd'],
  slate: ['#4b5a75', '#e6eaf2'],
} as const
export type Tone = keyof typeof TONES

/** The icon and colour of each page, by its address. */
const ICONS: Record<string, [LucideIcon, Tone]> = {
  '/': [House, 'indigo'],
  '/sections': [ClipboardList, 'sky'],
  '/students': [UsersRound, 'blue'],
  '/admissions': [UserPlus, 'purple'],
  '/attendance': [CalendarCheck, 'green'],
  '/attendance-summary': [ScrollText, 'teal'],
  '/tests': [FilePenLine, 'orange'],
  '/exams': [Award, 'red'],
  '/diary': [MessageSquare, 'pink'],
  '/timetable': [CalendarRange, 'amber'],

  '/accounts': [Banknote, 'green'],
  '/fees-due': [HandCoins, 'red'],
  '/fees': [ReceiptIndianRupee, 'teal'],
  '/bus': [Bus, 'orange'],
  '/transport': [Route, 'sky'],

  '/staff': [Users, 'green'],
  '/staff-attendance': [UserCheck, 'teal'],
  '/alumni': [GraduationCap, 'purple'],

  '/holidays': [CalendarDays, 'orange'],
  '/syllabus': [BookMarked, 'indigo'],
  '/structure': [Network, 'pink'],
  '/classes': [BookOpen, 'teal'],
  '/school': [Settings, 'slate'],
  '/audit': [ScrollText, 'amber'],
  '/platform': [School, 'indigo'],
  '/alerts': [BellRing, 'amber'],
  '/guide': [BookOpen, 'amber'],

  '/my': [House, 'indigo'],
  '/my/attendance': [CalendarCheck, 'green'],
  '/my/diary': [MessageSquare, 'pink'],
  '/my/tests': [FilePenLine, 'orange'],
  '/my/reports': [Award, 'red'],
  '/my/fees': [ReceiptIndianRupee, 'teal'],
  '/my/bus': [Bus, 'sky'],
  '/my/timetable': [CalendarRange, 'amber'],
  '/my/holidays': [CalendarDays, 'orange'],
  '/my/details': [ScrollText, 'slate'],

  '/school/details': [Building2, 'blue'],
  '/school/preferences': [SlidersHorizontal, 'purple'],
  '/school/boards': [Network, 'pink'],
  '/school/years': [CalendarRange, 'amber'],
  '/school/parts-of-the-app': [LayoutGrid, 'indigo'],
  '/school/attendance': [CalendarCheck, 'green'],
  '/school/admission-form': [UserPlus, 'purple'],
  '/school/exams': [Award, 'red'],
  '/school/fees': [ReceiptIndianRupee, 'teal'],
  '/school/transport': [Bus, 'orange'],
  '/school/accounts': [Banknote, 'green'],
  '/school/colours-and-style': [Palette, 'pink'],
  '/school/access': [ShieldCheck, 'blue'],
  // Anything with no icon of its own yet.
  '': [Clock, 'slate'],
}
export const iconOf = (path: string) => { const [icon, tone] = ICONS[path] ?? ICONS['']!; return { icon, tone, strong: TONES[tone][0], pale: TONES[tone][1] } }
export const hasIcon = (path: string) => path in ICONS

/** Wide letters are set a little smaller, so that every font needs about the same room. */
export const FONTS: Record<string, { family: string; size: string }> = {
  lexend: { family: "'Lexend Variable'", size: '.97rem' },
  nunito: { family: "'Nunito Variable'", size: '1.03rem' },
  poppins: { family: 'Poppins', size: '.94rem' },
  mukta: { family: 'Mukta', size: '1.0625rem' },
}

/** Puts the choices from School settings on the page. Before anyone logs in, these are the usual ones. */
export function applyTheme(school?: Me['school']) {
  const { style, dataset } = document.documentElement
  const font = FONTS[school?.font ?? 'lexend'] ?? FONTS.lexend!
  style.setProperty('--school', school?.colour ?? '#1f3a6e')
  style.setProperty('--font', font.family)
  style.setProperty('--size', font.size)
  dataset.menu = school?.menu ?? 'light'
}
