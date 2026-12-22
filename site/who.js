// Runs before the page is drawn. People who use the app do not see Contact us and Book a live demo.
// The app writes "member" when someone is logged in. A page opened from the app also has the app's page after #/.
try {
  if (location.hash.startsWith('#/')) sessionStorage.setItem('member', 'yes')
  if (localStorage.getItem('member') || sessionStorage.getItem('member')) document.documentElement.classList.add('member')
  if (sessionStorage.getItem('no-invite')) document.documentElement.classList.add('no-invite')
} catch { /* storage is off */ }
