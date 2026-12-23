/** The name of the product, in the two parts that the logo colours. The pictures of the logo are in web/public. */
export const NAME_PARTS = ['Adya', 'Setu']
export const NAME = NAME_PARTS.join('')
/** Where "Go to app" leads. The app's own server also gives out this website under /site/, so "/" is the app. */
export const APP_URL = process.env.APP_URL ?? '/'
export const LANGUAGES = { en: 'English', te: 'తెలుగు', hi: 'हिन्दी' }
/** How visitors reach us. The phone number and address are still placeholders: put in the real ones before the website opens to the public. */
export const CONTACT = { phone: '+91 00000 00000', email: 'maheshshivagoud@gmail.com', address: 'Office address, City, State, PIN code' }
export const CONTACT_IS_REAL = !/00000 00000|example\.com|Office address/.test(Object.values(CONTACT).join())
