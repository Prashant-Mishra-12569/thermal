import { startField } from '/field.js'

const API = 'https://thermal-api-production-898c0ea1.up.railway.app/v1'
const SVG = 'http://www.w3.org/2000/svg'
const $ = (selector) => document.querySelector(selector)

/** Everything from the server goes into the page as text, never as markup. */
function make(tag, props = {}, ...children) {
  const node = tag === 'svg' || props.svg ? document.createElementNS(SVG, tag) : document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'svg') continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value)
  }
  node.append(...children.filter((c) => c !== null && c !== undefined))
  return node
}
const shape = (tag, props) => make(tag, { svg: true, ...props })

const points = (x, y, r) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 - 90) * Math.PI) / 180
    return `${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`
  }).join(' ')

const HEAT = [[0.9, '#e8336b'], [0.7, '#ff6a3d'], [0.45, '#ff9f5a'], [0.2, '#ffd29a'], [0, '#fff1dc']]
const heatColor = (h) => HEAT.find(([stop]) => h >= stop)[1]

/** Width of a token's hexagon in px. `h` compares its buyers with the first one's. */
const bloomSize = (h) => Math.min(1, innerWidth / 1300 + 0.3) * (78 + 122 * Math.sqrt(h))

const fetchJson = async (path) => {
  const response = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

function timeAgo(seconds) {
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60))
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`
}

startField($('#field'))

// ---------------------------------------------------------------- live

const tokens = new Map()

async function showLive() {
  const heat = await fetchJson('/heat?scope=all&window=7d')
  const hot = heat.hot.filter((t) => t.symbol).slice(0, 8)
  if (!hot.length) throw new Error('nothing to show')
  const [first] = hot
  const sample = heat.source === 'seeker-sample'

  const sentence = $('#live-sentence')
  // The live numbers sit in hexagons, like on the map.
  const number = (n, h) => {
    const svg = make('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' })
    const color = heatColor(h)
    svg.append(shape('polygon', { points: points(50, 50, 45), fill: color, stroke: color, 'stroke-width': 8, 'stroke-linejoin': 'round' }))
    return make('span', { class: 'live-number' }, svg, make('b', {}, String(n)))
  }
  sentence.replaceChildren(
    'This week ',
    number(first.buyers, 0.95),
    sample ? ` of ${heat.sampleSize} Seeker owners bought ` : ' people on Thermal bought ',
    first.symbol,
    ...(typeof first.holding === 'number' ? ['. ', number(first.holding, 0.55), ' still hold it.'] : ['.']),
  )
  $('#live-source').textContent =
    (sample ? 'A random sample of Seeker owners, counted from their public trades. ' : 'Verified people on Thermal. ') +
    `Data by CoinGecko, read ${timeAgo(heat.updatedAt)}.`

  const most = Math.max(...hot.map((t) => t.buyers))
  $('#live-row').replaceChildren(
    ...hot.map((token) => {
      tokens.set(token.mint, token)
      const h = token.buyers / most
      const size = bloomSize(h)
      const tile = make('button', { type: 'button', class: 'bloom', onclick: () => pick(token.mint, true) })
      tile.style.setProperty('--size', `${size}px`)
      // Long names get smaller, so they stay inside.
      tile.style.setProperty('--word', `${Math.min(size * 0.17, (size * 1.25) / token.symbol.length)}px`)
      const svg = make('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' })
      const color = heatColor(0.2 + 0.75 * h ** 0.6)
      svg.append(shape('polygon', { points: points(50, 50, 46), fill: color, stroke: color, 'stroke-width': 7, 'stroke-linejoin': 'round' }))
      tile.append(svg, make('b', {}, token.symbol), make('span', {}, `${token.buyers} bought`))
      tile.setAttribute('aria-label', `${token.symbol}, ${token.buyers} bought it. Show its safety check`)
      return tile
    }),
  )
  return hot
}

// ---------------------------------------------------------------- safety

/** The same six sides as in the app, clockwise from the top right. */
const SIDES = [
  ['Selling', ['honeypot']],
  ['Rules', ['mint_authority', 'freeze_authority']],
  ['Owners', ['top_holders', 'creator_share']],
  ['Trading', ['price_move', 'unusual_trading', 'gt_score']],
  ['Age', ['pool_age']],
  ['Money', ['liquidity', 'liquidity_pull']],
]
const AWAY = { ok: 0, none: 0, warn: 13, risk: 30 }
const VERDICT = { healthy: 'Looks healthy', careful: 'Be careful', red: 'Red flags' }
const polar = (r, degrees) => [r * Math.cos((degrees * Math.PI) / 180), r * Math.sin((degrees * Math.PI) / 180)]

function buildHexagon() {
  const svg = $('#hexagon')
  SIDES.forEach(([name], i) => {
    const d = -60 + i * 60
    const corners = [polar(27, d - 30), polar(135, d - 30), polar(135, d + 30), polar(27, d + 30)]
    const [ux, uy] = polar(3, d)
    const group = shape('g', { class: 'side', 'data-level': 'none' })
    group.append(shape('polygon', { points: corners.map(([x, y]) => `${x + ux},${y + uy}`).join(' ') }))
    const [lx, ly] = polar(144, d)
    const text = shape('text', { x: lx, y: ly + 5, 'text-anchor': lx > 0 ? 'start' : 'end' })
    text.textContent = name
    group.append(text)
    svg.append(group)
  })
}

function setSides(checks) {
  document.querySelectorAll('#hexagon .side').forEach((group, i) => {
    const found = checks.filter((c) => SIDES[i][1].includes(c.id))
    const level = !found.length ? 'none' : found.some((c) => c.level === 'risk') ? 'risk' : found.some((c) => c.level === 'warn') ? 'warn' : 'ok'
    const [x, y] = polar(AWAY[level], -60 + i * 60)
    group.dataset.level = level
    group.style.transform = `translate(${x}px, ${y}px)`
  })
}

let wanted = null
async function pick(mint, scroll = false) {
  wanted = mint
  document.querySelectorAll('#picker button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mint === mint)))
  const box = $('#verdict')
  const name = tokens.get(mint)?.symbol ?? 'this token'
  if (scroll) $('#safety').scrollIntoView({ behavior: 'smooth', block: 'start' })
  box.setAttribute('aria-busy', 'true')
  $('#verdict-title').textContent = `Checking ${name}`
  $('#verdict-body').textContent = 'Selling $10 on paper, reading the token on chain, counting its owners.'
  $('#reasons').replaceChildren()
  setSides([])
  try {
    const { safety, token } = await fetchJson(`/token/${encodeURIComponent(mint)}`)
    // A newer choice wins.
    if (wanted !== mint) return
    const problems = [...safety.checks.filter((c) => c.level === 'risk'), ...safety.checks.filter((c) => c.level === 'warn')]
    setSides(safety.checks)
    $('#verdict-title').textContent = VERDICT[safety.verdict] ?? 'Be careful'
    const count = problems.length
    $('#verdict-body').textContent = count
      ? `${count === 1 ? 'One thing' : `${count} things`} to know before you buy ${token.symbol ?? name}.`
      : `We looked at six sides of ${token.symbol ?? name} and found nothing to worry about.`
    const shown = problems.length ? problems.slice(0, 3) : safety.checks.slice(0, 3)
    $('#reasons').replaceChildren(
      ...shown.map((c) => make('li', { 'data-level': c.level }, make('b', {}, c.text), c.why ? make('span', {}, c.why) : null)),
    )
  } catch {
    if (wanted !== mint) return
    $('#verdict-title').textContent = 'No answer right now'
    $('#verdict-body').textContent = 'Our server or CoinGecko did not answer. Pick the token again in a moment.'
  } finally {
    if (wanted === mint) box.setAttribute('aria-busy', 'false')
  }
}

/** There from the first moment, so the page does not jump when the live ones arrive. */
const KNOWN = [
  ['SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', 'SKR'],
  ['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'JUP'],
  ['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'BONK'],
]

function addToPicker(mint, symbol) {
  if ($(`#picker [data-mint="${CSS.escape(mint)}"]`)) return
  if (!tokens.has(mint)) tokens.set(mint, { mint, symbol })
  $('#picker').append(
    make('button', { type: 'button', 'data-mint': mint, 'aria-pressed': 'false', onclick: () => pick(mint) }, symbol),
  )
}

async function showPicker() {
  for (const [mint, symbol] of KNOWN) addToPicker(mint, symbol)
  // What everyone on Solana is chasing right now. These are the ones that tend to break apart.
  const trending = fetchJson('/trending').catch(() => ({ pools: [] }))
  const added = trending.then(({ pools }) => {
    const fresh = pools.filter((p) => p.symbol && !KNOWN.some(([mint]) => mint === p.mint))
    const unique = fresh.filter((p, n) => fresh.findIndex((q) => q.mint === p.mint) === n).slice(0, 4)
    for (const { mint, symbol } of unique) addToPicker(mint, symbol)
    return unique[0]?.mint
  })
  // Ask only when someone gets there: every check costs real work.
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return
    seen.disconnect()
    void added.then((mint) => {
      if (!wanted) void pick(mint ?? KNOWN[2][0])
    })
  }, { threshold: 0.2 })
  seen.observe($('#safety'))
}

buildHexagon()
setSides([])
$('#verdict-title').textContent = 'Pick a token'
void showPicker()

// Cold hexagons hold the place until the numbers are here.
$('#live-row').replaceChildren(
  ...Array.from({ length: 8 }, (_, i) => {
    const tile = make('div', { class: 'bloom cold' })
    tile.style.setProperty('--size', `${bloomSize(i ? 0.3 : 1)}px`)
    const svg = make('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' })
    svg.append(shape('polygon', { points: points(50, 50, 46), fill: '#f2ede5', stroke: '#f2ede5', 'stroke-width': 7, 'stroke-linejoin': 'round' }))
    tile.append(svg)
    return tile
  }),
)
showLive().catch(() => {
  $('#live-sentence').textContent = 'See what Seeker owners buy, and what they keep.'
  $('#live-source').textContent = 'The live numbers do not answer right now. The app shows them as soon as they are back.'
  $('#live-row').replaceChildren()
})

// ---------------------------------------------------------------- three people

const seats = [...document.querySelectorAll('.seat')]
const SEAT_WORDS = [
  'Nobody here. Tap a place to sit down.',
  'One person bought something. Thermal shows nothing.',
  'Two people. Still nothing: someone could guess who.',
  'Three people. Now the place lights up, and nobody can be picked out.',
]
function sit() {
  const count = seats.filter((s) => s.getAttribute('aria-pressed') === 'true').length
  $('#seats').dataset.count = String(count)
  $('#seat-words').textContent = SEAT_WORDS[count]
}
for (const seat of seats) {
  seat.addEventListener('click', () => {
    seat.setAttribute('aria-pressed', String(seat.getAttribute('aria-pressed') !== 'true'))
    sit()
  })
}
sit()
