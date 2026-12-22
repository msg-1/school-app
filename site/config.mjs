/** The name of the product. Change it here, and every page follows. */
export const NAME = 'School App'
/** Where "Go to app" leads. The app's own server also gives out this website under /site/, so "/" is the app. */
export const APP_URL = process.env.APP_URL ?? '/'
export const LANGUAGES = { en: 'English', te: 'తెలుగు', hi: 'हिन्दी' }
/** How visitors reach us. These are placeholders: put in the real details before the website opens to the public. */
export const CONTACT = { phone: '+91 00000 00000', email: 'contact@example.com', address: 'Office address, City, State, PIN code' }
export const CONTACT_IS_REAL = !/00000 00000|example\.com|Office address/.test(Object.values(CONTACT).join())
