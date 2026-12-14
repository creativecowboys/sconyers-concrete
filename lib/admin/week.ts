/**
 * Date math for the crew schedule board. Everything works on Postgres `date`
 * strings ("YYYY-MM-DD") through UTC, so the server's timezone can never shift
 * a day. "Today" comes from todayInGeorgia() in format.ts.
 */

const DAY_MS = 86_400_000

const isoPattern = /^\d{4}-\d{2}-\d{2}$/

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtc(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && isoPattern.test(value) && !Number.isNaN(toUtc(value))
}

export function addDays(iso: string, days: number) {
  return fromUtc(toUtc(iso) + days * DAY_MS)
}

/** The Monday on or before the given date. */
export function mondayOf(iso: string) {
  const weekday = new Date(toUtc(iso)).getUTCDay() // 0 = Sunday
  return addDays(iso, weekday === 0 ? -6 : 1 - weekday)
}

/** Seven dates, Monday first. */
export function weekDates(monday: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(iso: string) {
  return new Date(toUtc(iso)).getUTCDay()
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Mon" */
export function dayName(iso: string) {
  return DAY_NAMES[weekdayOf(iso)]
}

/** "Dec 14" */
export function shortDate(iso: string) {
  const [, m, d] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}`
}

/** "Dec 14 – 20, 2026" or "Dec 28 – Jan 3, 2027" */
export function weekLabel(monday: string) {
  const sunday = addDays(monday, 6)
  const [y1, m1] = monday.split('-').map(Number)
  const [y2, m2, d2] = sunday.split('-').map(Number)
  const end = m1 === m2 ? String(d2) : shortDate(sunday)
  return y1 === y2
    ? `${shortDate(monday)} – ${end}, ${y2}`
    : `${shortDate(monday)}, ${y1} – ${end}, ${y2}`
}

/**
 * The dates of `days` an entry covers. An entry with no end date, or an end
 * before its start, is a single day.
 */
export function daysCovered(startsOn: string, endsOn: string | null, days: string[]) {
  const end = endsOn && endsOn >= startsOn ? endsOn : startsOn
  return days.filter((day) => day >= startsOn && day <= end)
}
