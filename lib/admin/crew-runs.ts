/**
 * The Crews page's "On the board" list as back-to-back runs (Dave, Dec 17:
 * "on the crews page, on the days review. do them consecutively, not each day
 * being a card"). Entries for the same job, title, times and place that sit
 * on consecutive days become one card: "Dec 16 → Dec 20 · 5 days".
 *
 * Self-contained (no imports) so node --test can load it directly.
 */

export type BoardEntry = {
  id: string
  job_id: string | null
  title: string
  location: string | null
  notes: string | null
  starts_on: string
  ends_on: string | null
  start_time: string | null
  end_time: string | null
}

export type BoardRun<T extends BoardEntry = BoardEntry> = {
  /** the first entry, for the title, place and times */
  entry: T
  /** every entry in the run, for Remove */
  ids: string[]
  from: string
  to: string
  /** distinct days covered */
  days: number
}

const DAY_MS = 86_400_000

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function lastDay(e: BoardEntry) {
  return e.ends_on && e.ends_on > e.starts_on ? e.ends_on : e.starts_on
}

function sameKind(a: BoardEntry, b: BoardEntry) {
  return (
    (a.job_id ?? '') === (b.job_id ?? '') &&
    a.title === b.title &&
    (a.location ?? '') === (b.location ?? '') &&
    (a.notes ?? '') === (b.notes ?? '') &&
    (a.start_time ?? '') === (b.start_time ?? '') &&
    (a.end_time ?? '') === (b.end_time ?? '')
  )
}

/** Entries → runs of consecutive (or overlapping) days, in date order. */
export function boardRuns<T extends BoardEntry>(entries: T[]): BoardRun<T>[] {
  const sorted = [...entries].sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.id.localeCompare(b.id))
  const open: { run: BoardRun<T>; seen: Set<string> }[] = []
  const runs: BoardRun<T>[] = []
  for (const e of sorted) {
    const end = lastDay(e)
    // join a run of the same kind that reaches the day before this starts
    const target = open.find(
      ({ run }) => sameKind(run.entry, e) && toUtc(e.starts_on) - toUtc(run.to) <= DAY_MS
    )
    if (target) {
      target.run.ids.push(e.id)
      if (end > target.run.to) target.run.to = end
      for (let ms = toUtc(e.starts_on); ms <= toUtc(end) && target.seen.size < 4000; ms += DAY_MS) {
        target.seen.add(new Date(ms).toISOString().slice(0, 10))
      }
      target.run.days = target.seen.size
      continue
    }
    const seen = new Set<string>()
    for (let ms = toUtc(e.starts_on); ms <= toUtc(end) && seen.size < 4000; ms += DAY_MS) {
      seen.add(new Date(ms).toISOString().slice(0, 10))
    }
    const run: BoardRun<T> = { entry: e, ids: [e.id], from: e.starts_on, to: end, days: seen.size }
    open.push({ run, seen })
    runs.push(run)
  }
  return runs
}
