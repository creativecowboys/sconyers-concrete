/**
 * "Pick the span of how long" (Dave, Dec 15): the date math behind the home
 * calendar's click-a-day scheduler. Pure functions over "YYYY-MM-DD" strings,
 * worked through UTC so the server's timezone can never shift a day.
 *
 * Every day counts, Saturdays and Sundays included (Dave, Dec 17), so "three
 * days" is three days in a row on the calendar.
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

/**
 * The day the span finishes: the `count`th day counted from `start`, weekends
 * included. Dave, Dec 17: "weekends need to be scheduled the same as a
 * weekday, lets not skip them."
 */
export function spanEnd(start: string, count: number) {
  const n = Math.max(1, Math.floor(count))
  return addDays(start, n - 1)
}

/** Every day from start through end, weekends included, in order. */
export function spanDates(start: string, end: string) {
  const dates: string[] = []
  if (end < start) return dates
  for (let day = start; day <= end && dates.length < 4000; day = addDays(day, 1)) dates.push(day)
  return dates
}

/** Quick picks for "how long", in the order they show. */
export const SPAN_PRESETS: { label: string; days: number }[] = [
  { label: '1 day', days: 1 },
  { label: '2 days', days: 2 },
  { label: '3 days', days: 3 },
  { label: '1 week', days: 7 },
  { label: '2 weeks', days: 14 },
  { label: '1 month', days: 30 },
]

/**
 * `iso` moved by `n` days, forward or back, weekends included. The job page's
 * date pencil uses it for "+1 day" / "−1 day" on the finish.
 */
export function shiftDays(iso: string, n: number) {
  return addDays(iso, Math.trunc(n))
}
