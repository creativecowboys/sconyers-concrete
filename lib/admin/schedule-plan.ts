/**
 * What saving a job's crew / start / finish does to the crew calendar, as a
 * pure plan the Supabase code in job-schedule-sync.ts carries out.
 *
 * Only the job's own crew (the "Crew" line on the job) is moved. Other crews
 * booked on the job from the calendar, and a crew booked from the calendar on
 * a job whose Crew line is empty, are never touched: before Dec 17 a date or
 * crew change cleared every crew's days on the job from today on and rebuilt
 * only the Crew-line crew, which lost those bookings without a word. The home
 * calendar now marks crews that run over or under the job instead.
 */

/** The three job fields that decide the generated schedule. */
export type PlanKey = {
  crew_id: string | null
  start_date: string | null
  end_date: string | null
}

export type SyncPlan = {
  /** delete this crew's rows on the job dated `today` or later (null = none) */
  clearCrewId: string | null
  /** crew the new rows are for, and the days to write */
  crewId: string | null
  dates: string[]
}

const DAY_MS = 86_400_000

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

/**
 * Every day from `from` through `to`, weekends included (Dave, Dec 17), never
 * before `notBefore`.
 */
export function daysBetween(from: string, to: string, notBefore?: string) {
  const dates: string[] = []
  const start = notBefore && notBefore > from ? notBefore : from
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return dates
  for (let ms = toUtc(start); ms <= toUtc(to) && dates.length < 2000; ms += DAY_MS) {
    dates.push(new Date(ms).toISOString().slice(0, 10))
  }
  return dates
}

function changed(prev: PlanKey, next: PlanKey) {
  return (
    (prev.crew_id ?? null) !== (next.crew_id ?? null) ||
    (prev.start_date ?? null) !== (next.start_date ?? null) ||
    (prev.end_date ?? null) !== (next.end_date ?? null)
  )
}

/**
 * Which days the job's own crew (the Crew line) gets, past days included
 * where the crew is new to those days (Dave, Dec 17: "we need the default to
 * be the length of the job, even if it was in the past"):
 *
 *   new job, or a crew put on a job that had none  every day of the job
 *   the same crew, dates changed                   today onward, plus any
 *                                                  past days before the old
 *                                                  start (the job grew back)
 *   one crew swapped for another                   today onward: the old crew
 *                                                  worked the past days
 *
 * Past rows are never deleted: they are the days-on-site history.
 *
 * @param previous the job before the save, or null for a new job
 * @param next     the job as saved
 * @param today    "YYYY-MM-DD" in Georgia
 * @param alreadyBooked days the next crew will still have on this job after
 *                 the clear; those are not written twice
 * @returns null when nothing about the schedule changed
 */
export function planCrewSync(
  previous: PlanKey | null,
  next: PlanKey,
  today: string,
  alreadyBooked: string[] = []
): SyncPlan | null {
  if (previous && !changed(previous, next)) return null

  const clearCrewId = previous?.crew_id ?? null
  const crewId = next.crew_id ?? null
  if (!crewId || !next.start_date) return { clearCrewId, crewId, dates: [] }

  // A start with no finish is a one-day job (Dave, Dec 17).
  const end = next.end_date && next.end_date >= next.start_date ? next.end_date : next.start_date
  let dates = daysBetween(next.start_date, end)
  if (previous && clearCrewId) {
    // Swapped crew: today on. Same crew: today on, plus days before the old
    // start (all of them when the job had no dates before).
    const oldStart = crewId === clearCrewId ? (previous.start_date ?? '9999-12-31') : null
    dates = dates.filter((d) => d >= today || (oldStart !== null && d < oldStart))
  }
  if (alreadyBooked.length > 0) {
    const booked = new Set(alreadyBooked)
    dates = dates.filter((d) => !booked.has(d))
  }
  return { clearCrewId, crewId, dates }
}
