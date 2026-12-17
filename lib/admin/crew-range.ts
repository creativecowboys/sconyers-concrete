/**
 * One crew's days on one job, worked out from its crew_events rows.
 *
 * Dave, Dec 17: "we need the default to be the length of the job, even if it
 * was in the past. Then the option to change the date. or add a second crew
 * if needed with their own dates". The job page books a crew on a job and
 * changes that crew's dates; the calendar books one too. These pure helpers
 * say which rows to delete and which days to add, so nothing is booked twice
 * and rows already inside the dates are left exactly as they are.
 *
 * Self-contained (no imports) so node --test can load it directly.
 */

export type CrewRow = { id: string; starts_on: string; ends_on: string | null }

const DAY_MS = 86_400_000
const ISO = /^\d{4}-\d{2}-\d{2}$/
/** A year and a bit: the most the schedule writes; stops a typo running away. */
const CAP = 800

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

/** Every day from `from` through `to`, weekends included. */
export function everyDay(from: string, to: string): string[] {
  const out: string[] = []
  if (!ISO.test(from) || !ISO.test(to)) return out
  for (let ms = toUtc(from); ms <= toUtc(to) && out.length < CAP; ms += DAY_MS) {
    out.push(new Date(ms).toISOString().slice(0, 10))
  }
  return out
}

/** The days one row covers: one day, or every day of its range. */
export function rowDays(row: { starts_on: string; ends_on: string | null }): string[] {
  if (!ISO.test(row.starts_on)) return []
  const end = row.ends_on && ISO.test(row.ends_on) && row.ends_on > row.starts_on ? row.ends_on : row.starts_on
  return everyDay(row.starts_on, end)
}

/** Every day the rows cover, deduped. */
export function bookedDays(rows: { starts_on: string; ends_on: string | null }[]): Set<string> {
  const days = new Set<string>()
  for (const row of rows) for (const d of rowDays(row)) days.add(d)
  return days
}

/** Adding a crew: the days in from..to it does not have yet. */
export function daysToAdd(rows: { starts_on: string; ends_on: string | null }[], from: string, to: string): string[] {
  const have = bookedDays(rows)
  return everyDay(from, to).filter((d) => !have.has(d))
}

export type RangePlan = { deleteIds: string[]; addDates: string[] }

/**
 * Setting a crew's dates on a job to from..to, past days included.
 * A row wholly inside the dates stays as it is. A row with any day outside
 * goes; the days it had inside the dates are written back as single days.
 * Then every day still missing is added.
 */
export function planCrewRange(rows: CrewRow[], from: string, to: string): RangePlan {
  const deleteIds: string[] = []
  const kept = new Set<string>()
  for (const row of rows) {
    const days = rowDays(row)
    if (days.length > 0 && days.every((d) => d >= from && d <= to)) {
      for (const d of days) kept.add(d)
    } else {
      deleteIds.push(row.id)
    }
  }
  const addDates = everyDay(from, to).filter((d) => !kept.has(d))
  return { deleteIds, addDates }
}
