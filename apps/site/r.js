// Shows the room code from the address and passes it to the app. Nothing is sent anywhere.
const code = decodeURIComponent(location.pathname.split('/')[2] ?? '').replace(/[\s-]/g, '').toUpperCase()
if (/^[2-9A-HJKMNP-Z]{6}$/.test(code)) {
  const line = document.getElementById('code')
  line.textContent = `${code.slice(0, 3)} ${code.slice(3)}`
  line.hidden = false
  document.getElementById('open').href = `thermal://r/${code}`
} else {
  document.getElementById('open').hidden = true
}
