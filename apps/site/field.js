// A honeycomb that behaves like warm metal: heat spreads from tile to tile and slowly cools.
// The pointer warms it. Until someone moves it, three quiet wanderers do.

const RAMP = [
  [0, '#f2ede5'],
  [0.14, '#fff1dc'],
  [0.32, '#ffd29a'],
  [0.54, '#ff9f5a'],
  [0.76, '#ff6a3d'],
  [1, '#e8336b'],
]
const STEPS = 72
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const COLORS = Array.from({ length: STEPS }, (_, n) => {
  const h = n / (STEPS - 1)
  const i = Math.max(0, RAMP.findLastIndex(([stop]) => stop <= h))
  const [from, to] = [RAMP[i], RAMP[Math.min(i + 1, RAMP.length - 1)]]
  const along = to[0] > from[0] ? (h - from[0]) / (to[0] - from[0]) : 0
  const [a, b] = [rgb(from[1]), rgb(to[1])]
  return `rgb(${a.map((c, k) => Math.round(c + (b[k] - c) * along)).join(' ')})`
})

export function startField(canvas) {
  const ctx = canvas.getContext('2d')
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let cols = 0
  let rows = 0
  let r = 0
  let stepX = 0
  let stepY = 0
  let heat = new Float32Array(0)
  let next = new Float32Array(0)
  const pointer = { x: 0, y: 0, power: 0, seen: false }

  const at = (col, row) => [col * stepX + (row % 2 ? stepX / 2 : 0), row * stepY]

  function resize() {
    const { width, height } = canvas.getBoundingClientRect()
    const scale = Math.min(devicePixelRatio || 1, 2)
    canvas.width = width * scale
    canvas.height = height * scale
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    r = width < 700 ? 19 : Math.min(30, width / 52)
    stepX = Math.sqrt(3) * (r + 2)
    stepY = 1.5 * (r + 2)
    cols = Math.ceil(width / stepX) + 2
    rows = Math.ceil(height / stepY) + 2
    heat = new Float32Array(cols * rows)
    next = new Float32Array(cols * rows)
    // Warm from the first moment, as if it had been running for a while.
    for (let i = 0; i < 110; i++) step(performance.now() - (110 - i) * 33, true)
    draw()
  }

  function warm(x, y, power, reach) {
    const row0 = Math.max(0, Math.floor((y - reach) / stepY))
    const row1 = Math.min(rows - 1, Math.ceil((y + reach) / stepY))
    for (let row = row0; row <= row1; row++) {
      for (let col = Math.max(0, Math.floor((x - reach) / stepX) - 1); col <= Math.min(cols - 1, (x + reach) / stepX + 1); col++) {
        const [tx, ty] = at(col, row)
        const near = 1 - Math.hypot(tx - x, ty - y) / reach
        if (near > 0) heat[row * cols + col] = Math.min(1, heat[row * cols + col] + power * near * near)
      }
    }
  }

  function step(time, alone) {
    const w = cols * stepX
    const h = rows * stepY
    const t = time / 1000
    const calm = alone ? 1 : 0.45
    warm(w * (0.62 + 0.2 * Math.sin(t * 0.21)), h * (0.3 + 0.16 * Math.cos(t * 0.27)), 0.075 * calm, r * 5.6)
    warm(w * (0.28 + 0.2 * Math.cos(t * 0.17 + 2)), h * (0.22 + 0.14 * Math.sin(t * 0.23)), 0.05 * calm, r * 4.6)
    warm(w * (0.82 + 0.12 * Math.sin(t * 0.19 + 4)), h * (0.74 + 0.16 * Math.cos(t * 0.15)), 0.06 * calm, r * 5)
    if (pointer.power > 0.01) {
      warm(pointer.x, pointer.y, 0.16 * pointer.power, r * 4.2)
      pointer.power *= 0.965
    }
    for (let row = 0; row < rows; row++) {
      // Odd rows sit half a tile to the right.
      const shift = row % 2
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col
        const get = (c, q) => (c < 0 || q < 0 || c >= cols || q >= rows ? heat[i] : heat[q * cols + c])
        const around =
          get(col - 1, row) + get(col + 1, row) +
          get(col - 1 + shift, row - 1) + get(col + shift, row - 1) +
          get(col - 1 + shift, row + 1) + get(col + shift, row + 1)
        next[i] = (heat[i] + 0.13 * (around / 6 - heat[i])) * 0.985
      }
    }
    ;[heat, next] = [next, heat]
  }

  const corners = Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 - 90) * Math.PI) / 180
    return [Math.cos(a), Math.sin(a)]
  })

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // One path per colour: far fewer calls than one per tile.
    const paths = new Map()
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const shade = Math.min(STEPS - 1, Math.round(heat[row * cols + col] * (STEPS - 1)))
        let path = paths.get(shade)
        if (!path) paths.set(shade, (path = new Path2D()))
        const [x, y] = at(col, row)
        corners.forEach(([cx, cy], i) => path[i ? 'lineTo' : 'moveTo'](x + cx * r, y + cy * r))
        path.closePath()
      }
    }
    for (const [shade, path] of paths) {
      ctx.fillStyle = COLORS[shade]
      ctx.fill(path)
    }
  }

  const move = (event) => {
    const box = canvas.getBoundingClientRect()
    pointer.x = event.clientX - box.left
    pointer.y = event.clientY - box.top
    pointer.power = 1
    pointer.seen = true
  }
  const area = canvas.parentElement
  area.addEventListener('pointermove', move, { passive: true })
  area.addEventListener('pointerdown', (event) => {
    move(event)
    if (!still) warm(pointer.x, pointer.y, 0.9, r * 5)
  }, { passive: true })

  let visible = true
  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(canvas)
  new ResizeObserver(resize).observe(canvas)

  let last = 0
  function frame(time) {
    // Thirty pictures a second are plenty for heat, and nothing runs while it cannot be seen.
    if (visible && !document.hidden && time - last > 31) {
      last = time
      step(time, !pointer.seen)
      draw()
    }
    requestAnimationFrame(frame)
  }
  resize()
  if (!still) requestAnimationFrame(frame)
}
