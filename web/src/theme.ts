import '@fontsource-variable/inter'
import '@fontsource-variable/lexend'
import '@fontsource-variable/nunito'
import '@fontsource/mukta/400.css'
import '@fontsource/mukta/500.css'
import '@fontsource/mukta/700.css'
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/700.css'
import { Award, Banknote, BellRing, BookMarked, BookOpen, Building2, Bus, CalendarCheck, CalendarDays, CalendarRange, Clock, ClipboardList, FilePenLine, GraduationCap, HandCoins, House, KeyRound, LayoutGrid, type LucideIcon, Mail, MessageSquare, Network, Palette, ReceiptIndianRupee, Route, School, ScrollText, Settings, ShieldCheck, UserCog, SlidersHorizontal, TriangleAlert, UserCheck, UserPlus, Users, UsersRound, WalletCards } from 'lucide-react'
import type { Me } from './api'

/**
 * How the app looks. Change it here, and every page follows.
 * Icons come from Lucide. Find more at https://lucide.dev/icons, add the name to the list above, and use it below.
 */

/** Soft colours. The first is the icon, and the second is the pale space behind it. White must stay readable on the first. */
const TONES = {
  blue: ['#4f77b0', '#eaf0f9'],
  indigo: ['#6768b3', '#eeeefa'],
  purple: ['#8a66ab', '#f4eefa'],
  pink: ['#b3608a', '#fbeef5'],
  red: ['#bb5f59', '#fbeeed'],
  orange: ['#b36d3f', '#fbf0e8'],
  amber: ['#96752f', '#f8f2e0'],
  green: ['#4c8263', '#e9f4ed'],
  teal: ['#3f7f85', '#e7f3f4'],
  sky: ['#437fa3', '#e8f2f8'],
  slate: ['#677387', '#eff1f5'],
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
  '/payslips': [WalletCards, 'purple'],
  '/alumni': [GraduationCap, 'purple'],

  '/holidays': [CalendarDays, 'orange'],
  '/syllabus': [BookMarked, 'indigo'],
  '/structure': [Network, 'pink'],
  '/classes': [BookOpen, 'teal'],
  '/school': [Settings, 'slate'],
  '/audit': [ScrollText, 'amber'],
  '/platform': [School, 'indigo'],
  '/enquiries': [Mail, 'teal'],
  '/problems': [TriangleAlert, 'orange'],
  '/reset-password': [KeyRound, 'purple'],
  '/alerts': [BellRing, 'amber'],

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
  '/my/login': [KeyRound, 'indigo'],

  '/school/details': [Building2, 'blue'],
  '/school/preferences': [SlidersHorizontal, 'purple'],
  '/school/boards': [Network, 'pink'],
  '/school/years': [CalendarRange, 'amber'],
  '/school/parts-of-the-app': [LayoutGrid, 'indigo'],
  '/school/attendance': [CalendarCheck, 'green'],
  '/school/diary': [MessageSquare, 'pink'],
  '/school/admission-form': [UserPlus, 'purple'],
  '/school/exams': [Award, 'red'],
  '/school/fees': [ReceiptIndianRupee, 'teal'],
  '/school/transport': [Bus, 'orange'],
  '/school/accounts': [Banknote, 'green'],
  '/school/colours-and-style': [Palette, 'pink'],
  '/school/access': [ShieldCheck, 'blue'],
  '/school/person': [UserCog, 'purple'],
  // Anything with no icon of its own yet.
  '': [Clock, 'slate'],
}
export const iconOf = (path: string) => { const [icon, tone] = ICONS[path] ?? ICONS['']!; return { icon, tone, strong: TONES[tone][0], pale: TONES[tone][1] } }
export const hasIcon = (path: string) => path in ICONS

/** Wide letters are set a little smaller, so that every font needs about the same room. */
export const FONTS: Record<string, { family: string; size: number; bold: string }> = {
  inter: { family: "'Inter Variable'", size: 1, bold: '600' },
  lexend: { family: "'Lexend Variable'", size: 0.97, bold: '600' },
  nunito: { family: "'Nunito Variable'", size: 1.03, bold: '700' },
  poppins: { family: 'Poppins', size: 0.94, bold: '700' },
  mukta: { family: 'Mukta', size: 1.0625, bold: '700' },
}

/** What a school picks under Text size. Everything on a page grows or shrinks together. */
export const TEXT_SIZES: Record<string, number> = { small: .92, normal: 1, large: 1.12 }

/** Puts the choices from School settings on the page. Before anyone logs in, these are the usual ones. */
export function applyTheme(school?: Me['school']) {
  const { style, dataset } = document.documentElement
  const font = FONTS[school?.font ?? 'inter'] ?? FONTS.inter!
  style.setProperty('--school', school?.colour ?? '#4a6d9e')
  style.setProperty('--font', font.family)
  style.setProperty('--size', `${font.size * (TEXT_SIZES[school?.textSize ?? 'normal'] ?? 1)}rem`)
  style.setProperty('--bold', font.bold)
  dataset.menu = school?.menu ?? 'white'
}
