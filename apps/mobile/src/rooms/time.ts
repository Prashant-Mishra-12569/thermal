const DAY = 24 * 3600_000

/** "today at 18:30", "tomorrow at 09:00", "Mon at 09:00". Uses the phone's time zone and clock style. */
export function showEnd(endsAtSec: number, now: number): string {
  const end = new Date(endsAtSec * 1000)
  const time = end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((startOfDay(end) - startOfDay(new Date(now))) / DAY)
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : end.toLocaleDateString('en', { weekday: 'long' })
  return `${day} at ${time}`
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
