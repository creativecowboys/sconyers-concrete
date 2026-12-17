/**
 * A job's work dates (Dave, Dec 17):
 *   "on the jobs, if there is a start date, but no end date, lets just make it
 *    be a one day event on the calendar."
 *   "we need the option to add more days like if they took a break for a
 *    couple weeks. Then come back to the job. then the ability to keep adding
 *    dates"
 *
 * The job's own start / finish is its first stretch of work. Extra stretches
 * live in job_date_ranges. Pure functions over "YYYY-MM-DD" strings; no
 * imports so the tests can load this file directly.
 */

export type DateSpan = { start: string; end: string }
export type ExtraRange = { id?: string; starts_on: string; ends_on: string | null }
type JobDates = { start_date: string | null; end_date: string | null }

/** The job's own dates as a span. A start with no finish is a one-day job. */
export function mainSpan(job: JobDates): DateSpan | null {
  const start = job.start_date ?? job.end_date
  if (!start) return null
  const end = job.end_date && job.end_date >= start ? job.end_date : start
  return { start, end }
}

/** The finish to use for a job's dates: the finish, or the start on its own. */
export function jobFinish(job: JobDates): string | null {
  return mainSpan(job)?.end ?? null
}

/** Every stretch of work on the job, in date order, overlaps kept as given. */
export function jobSpans(job: JobDates, extras: ExtraRange[] = []): DateSpan[] {
  const spans: DateSpan[] = []
  const main = mainSpan(job)
  if (main) spans.push(main)
  for (const r of extras) {
    const end = r.ends_on && r.ends_on >= r.starts_on ? r.ends_on : r.starts_on
    spans.push({ start: r.starts_on, end })
  }
  return spans.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
}

/** The last day of work across every stretch: what days over / under use. */
export function lastWorkDay(job: JobDates, extras: ExtraRange[] = []): string | null {
  let last: string | null = null
  for (const s of jobSpans(job, extras)) if (!last || s.end > last) last = s.end
  return last
}

/** The first day of work across every stretch. */
export function firstWorkDay(job: JobDates, extras: ExtraRange[] = []): string | null {
  const spans = jobSpans(job, extras)
  return spans.length ? spans[0].start : null
}

function nextDay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + 86_400_000).toISOString().slice(0, 10)
}

/**
 * The break days: days after the first day of work and before the last that
 * no stretch covers. A crew booked across a break skips these. Days before the
 * start or after the last finish are not breaks (a crew can run over).
 */
export function breakDays(spans: DateSpan[]): Set<string> {
  const out = new Set<string>()
  if (spans.length < 2) return out
  const sorted = [...spans].sort((a, b) => a.start.localeCompare(b.start))
  let covered = sorted[0].end
  for (const s of sorted.slice(1)) {
    for (let d = nextDay(covered); d < s.start; d = nextDay(d)) out.add(d)
    if (s.end > covered) covered = s.end
  }
  return out
}

/** `dates` with the job's break days left out. */
export function skipBreaks(dates: string[], spans: DateSpan[]) {
  const breaks = breakDays(spans)
  return breaks.size ? dates.filter((d) => !breaks.has(d)) : dates
}
