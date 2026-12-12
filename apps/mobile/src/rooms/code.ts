// The same letters as the server: none that look alike.
const CODE = /^[2-9A-HJKMNP-Z]{6}$/
const LINK = /^(?:https:\/\/getthermal\.pages\.dev\/r\/|thermal:\/\/\/?r\/)([^/?#]+)\/?(?:[?#].*)?$/i

/** A room code from what someone typed, scanned or opened. Null when it is something else. */
export function readRoomCode(text: string | string[] | undefined): string | null {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  const code = (LINK.exec(trimmed)?.[1] ?? trimmed).replace(/[\s-]/g, '').toUpperCase()
  return CODE.test(code) ? code : null
}

/** Easier to read out: ABC 234. */
export const showRoomCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`
