/**
 * "Pick the span of how long" (Dave, Dec 15): the date math behind the home
 * calendar's click-a-day scheduler. Pure functions over "YYYY-MM-DD" strings,
 * worked through UTC so the server's timezone can never shift a day.
 *
 * A span is counted in working days (Mon–Fri) unless weekends are switched on,
 * because "three days" on a concrete job means three days the crew is out.
 */

const DAY_MS = 86_400_000

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtc(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

function addDays(iso: string, n: number) {
  return fromUtc(toUtc(iso) + n * DAY_MS)
}

export function isWeekendIso(iso: string) {
  const dow = new Date(toUtc(iso)).getUTCDay()
  return dow === 0 || dow === 6
}

/**
 * The day the span finishes: the `count`th day counted from `start`, skipping
 * Saturdays and Sundays unless `weekends`. A start that lands on a weekend
 * begins counting on the Monday after.
 */
export function spanEnd(start: string, count: number, weekends = false) {
  const n = Math.max(1, Math.floor(count))
  let day = start
  let counted = 0
  // a year is plenty; the action refuses anything longer anyway
  for (let guard = 0; guard < 800; guard++) {
    if (weekends || !isWeekendIso(day)) counted += 1
    if (counted === n) return day
    day = addDays(day, 1)
  }
  return day
}

/** Every day from start through end that the crew works, in order. */
export function spanDates(start: string, end: string, weekends = false) {
  const dates: string[] = []
  if (end < start) return dates
  for (let day = start; day <= end && dates.length < 800; day = addDays(day, 1)) {
    if (weekends || !isWeekendIso(day)) dates.push(day)
  }
  return dates
}

/** Quick picks for "how long", in the order they show. */
export const SPAN_PRESETS: { label: string; days: number }[] = [
  { label: '1 day', days: 1 },
  { label: '2 days', days: 2 },
  { label: '3 days', days: 3 },
  { label: '1 week', days: 5 },
  { label: '2 weeks', days: 10 },
  { label: '1 month', days: 22 },
]

/**
 * `iso` moved by `n` working days (Mon–Fri), forward or back. The job page's
 * date pencil uses it for "+1 day" / "−1 day" on the finish, so a crew's run
 * stretches or shrinks by a day they actually work. A weekend start first
 * steps onto the nearest working day in the direction of travel.
 */
export function shiftWorkdays(iso: string, n: number) {
  const step = n < 0 ? -1 : 1
  let left = Math.abs(Math.trunc(n))
  let day = iso
  for (let guard = 0; guard < 800 && left > 0; guard++) {
    day = addDays(day, step)
    if (!isWeekendIso(day)) left -= 1
  }
  return day
}
