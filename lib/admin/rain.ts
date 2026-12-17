/**
 * Rain days (Dave, Dec 17: "on a rainy day, they can't work. that rain day
 * can show. Then on the calendar, can that rain day be red in their little
 * job slot?"). A row is one day, for one job or (job_id null) every job that
 * day. Pure functions; no imports so the tests can load this file directly.
 */

export type RainRow = { day: string; job_id: string | null }

export type RainIndex = {
  /** days rained out for every job */
  all: Set<string>
  /** job id → days rained out for that job only */
  byJob: Map<string, Set<string>>
}

export function rainIndex(rows: RainRow[]): RainIndex {
  const all = new Set<string>()
  const byJob = new Map<string, Set<string>>()
  for (const row of rows) {
    if (!row.job_id) {
      all.add(row.day)
      continue
    }
    const set = byJob.get(row.job_id) ?? new Set<string>()
    set.add(row.day)
    byJob.set(row.job_id, set)
  }
  return { all, byJob }
}

export function isRainDay(index: RainIndex, day: string, jobId: string | null) {
  if (index.all.has(day)) return true
  return jobId ? (index.byJob.get(jobId)?.has(day) ?? false) : false
}

/**
 * The days in `range` that a job is rained out, in order. `range` is the days
 * the job's bar covers.
 */
export function rainDaysFor(index: RainIndex, jobId: string, range: string[]) {
  return range.filter((day) => isRainDay(index, day, jobId))
}

/**
 * Which days to insert to mark `dates` as rain for `jobId` (null = every
 * job), leaving out days already marked the same way.
 */
export function rainToAdd(existing: RainRow[], jobId: string | null, dates: string[]) {
  const have = new Set(existing.filter((r) => (r.job_id ?? null) === jobId).map((r) => r.day))
  return dates.filter((d) => !have.has(d))
}

/**
 * A CSS background that paints the rain columns of a bar red: the bar spans
 * `cols` day columns and `rain` holds the 0-based columns that are rain days.
 * Null when none are.
 */
export function rainBackground(cols: number, rain: number[], color = '#d93025') {
  const hits = [...new Set(rain)].filter((c) => c >= 0 && c < cols).sort((a, b) => a - b)
  if (hits.length === 0 || cols <= 0) return null
  const pct = (n: number) => `${+((n / cols) * 100).toFixed(3)}%`
  const stops: string[] = []
  for (const c of hits) {
    stops.push(`transparent ${pct(c)}`, `${color} ${pct(c)}`, `${color} ${pct(c + 1)}`, `transparent ${pct(c + 1)}`)
  }
  return `linear-gradient(to right, ${stops.join(', ')})`
}
