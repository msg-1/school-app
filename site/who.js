// Chrome on Android tells once that the app can be added. It can come before site.js has run.
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.canAdd = e; dispatchEvent(new Event('can-add')) })
// Runs before the page is drawn. On the guides, people who use the app do not see Contact us and Book a live demo.
// The app writes "member" when someone is logged in. A guide opened from the app also has the app's page after #/.
try {
  if (/\/guides?(\/|\.html)/.test(location.pathname) && (location.hash.startsWith('#/') || localStorage.getItem('member'))) document.documentElement.classList.add('member')
  if (sessionStorage.getItem('no-invite')) document.documentElement.classList.add('no-invite')
} catch { /* storage is off */ }
