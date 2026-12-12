/** Corners of a hexagon standing on a tip, for an SVG polygon. `r` is the distance from the middle to a tip. */
export const hexPoints = (x: number, y: number, r: number): string =>
  Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 - 90) * Math.PI) / 180
    return `${(x + r * Math.cos(a)).toFixed(2)},${(y + r * Math.sin(a)).toFixed(2)}`
  }).join(' ')

/** Width of such a hexagon compared with its height. */
export const HEX_RATIO = Math.sqrt(3) / 2
