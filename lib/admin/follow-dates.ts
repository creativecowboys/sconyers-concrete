/**
 * Moving a job's dates moves every crew on it (Dec 18: Josh found that
 * changing a job's dates "wasn't working correctly": only the job's Crew-line
 * crew moved, so a crew put on with "Add a crew" stayed on the old days).
 *
 * The rule, per crew, for the job's own dates (its first stretch):
 *   - the dates just moved (same number of days, new start): the crew's days
 *     move by the same number of days, breaks and all
 *   - otherwise (longer or shorter):
 *       a crew that was on from the job's first day starts on the new first day
 *       a crew that was on through the job's last day runs to the new last day
 *       days that fall outside the new dates come off
 *   - days in the job's later stretches ("+ Add more dates") are left alone
 *
 * Self-contained (no imports) so node --test can load it directly.
 */

export type Span = { start: string; end: string }

const DAY_MS = 86_400_000
const ISO = /^\d{4}-\d{2}-\d{2}$/

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtc(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

function days(from: string, to: string): string[] {
  const out: string[] = []
  if (!ISO.test(from) || !ISO.test(to)) return out
  for (let ms = toUtc(from); ms <= toUtc(to) && out.length < 5000; ms += DAY_MS) out.push(fromUtc(ms))
  return out
}

function length(span: Span) {
  return Math.round((toUtc(span.end) - toUtc(span.start)) / DAY_MS) + 1
}

/**
 * One crew's days after the job's own dates change from `old` to `next`.
 * `keep` holds days in the job's later stretches: those stay as they are.
 */
export function followJobDates(crewDays: string[], old: Span, next: Span, keep: Set<string> = new Set()): string[] {
  const kept = crewDays.filter((d) => keep.has(d))
  const core = crewDays.filter((d) => !keep.has(d))
  if (core.length === 0) return [...new Set(crewDays)].sort()

  const out = new Set(kept)
  if (length(old) === length(next) && old.start !== next.start) {
    const delta = toUtc(next.start) - toUtc(old.start)
    for (const d of core) out.add(fromUtc(toUtc(d) + delta))
    return [...out].sort()
  }

  const hadFirst = core.some((d) => d <= old.start)
  const hadLast = core.some((d) => d >= old.end)
  for (const d of core) {
    if (d >= old.start && d <= old.end) {
      if (d >= next.start && d <= next.end) out.add(d)
    } else if (d < old.start) {
      // Started before the job: keep, unless the job now starts later.
      if (next.start <= old.start) out.add(d)
    } else if (next.end >= old.end) {
      // Ran over the job's end: keep, unless the job now ends sooner.
      out.add(d)
    }
  }
  if (hadFirst && next.start < old.start) {
    const to = old.start <= next.end ? fromUtc(toUtc(old.start) - DAY_MS) : next.end
    for (const d of days(next.start, to)) out.add(d)
  }
  if (hadLast && next.end > old.end) {
    const from = old.end >= next.start ? fromUtc(toUtc(old.end) + DAY_MS) : next.start
    for (const d of days(from, next.end)) out.add(d)
  }
  return [...out].sort()
}
