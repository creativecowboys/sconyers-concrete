/**
 * Billing-day recap for the job page (Dave, Dec 17: "On the job card, there
 * need to be a list of dates crews were on the job. as a recap for billing
 * days.").
 *
 * One entry per crew booked on the job: every date it is on the calendar for
 * the job, split into days already worked (today and before) and days still
 * booked ahead. A booking with an end date counts every day in its range,
 * weekends included, and a crew booked twice on the same day counts once.
 *
 * Pure, over "YYYY-MM-DD" strings worked through UTC, so it unit-tests
 * without a database and the server's timezone never shifts a day.
 */

export type RecapBooking = {
  crew_id: string
  starts_on: string
  ends_on: string | null
}

export type CrewRecap = {
  crewId: string
  crewName: string
  /** dates on or before today, in order */
  worked: string[]
  /** dates after today, in order */
  booked: string[]
}

/** A run of back-to-back days, for showing "Dec 24 – Dec 28" instead of five dates. */
export type DayRun = { from: string; to: string; days: number }

const DAY_MS = 86_400_000
const ISO = /^\d{4}-\d{2}-\d{2}$/

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtc(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

/** Every crew booked on the job, by name, with its dates. */
export function crewDayRecap(
  bookings: RecapBooking[],
  crewNames: Map<string, string>,
  today: string
): CrewRecap[] {
  const byCrew = new Map<string, Set<string>>()
  for (const b of bookings) {
    if (!ISO.test(b.starts_on)) continue
    const start = toUtc(b.starts_on)
    const rawEnd = b.ends_on && ISO.test(b.ends_on) ? toUtc(b.ends_on) : start
    const end = Math.max(start, rawEnd)
    let dates = byCrew.get(b.crew_id)
    if (!dates) {
      dates = new Set()
      byCrew.set(b.crew_id, dates)
    }
    // a year and a bit is the most the schedule writes; stop a typo running away
    for (let ms = start; ms <= end && dates.size < 4000; ms += DAY_MS) dates.add(fromUtc(ms))
  }

  const out: CrewRecap[] = []
  for (const [crewId, set] of byCrew) {
    const all = [...set].sort()
    out.push({
      crewId,
      crewName: crewNames.get(crewId) ?? 'Crew',
      worked: all.filter((d) => d <= today),
      booked: all.filter((d) => d > today),
    })
  }
  return out.sort((a, b) => a.crewName.localeCompare(b.crewName))
}

/** Sorted dates → runs of consecutive days. */
export function dayRuns(dates: string[]): DayRun[] {
  const runs: DayRun[] = []
  for (const date of dates) {
    const last = runs[runs.length - 1]
    if (last && toUtc(date) - toUtc(last.to) === DAY_MS) {
      last.to = date
      last.days += 1
    } else {
      runs.push({ from: date, to: date, days: 1 })
    }
  }
  return runs
}

export type RecapBlock = DayRun & { worked: number }

/**
 * One block per stretch of back-to-back days for one crew (Dave, Dec 18: "Can
 * we make them blocks where instead of having every day listed, just the
 * consecutive days are listed in one card."). `worked` counts the days in the
 * stretch up to today; the rest are still booked.
 */
export function recapBlocks(worked: string[], booked: string[]): RecapBlock[] {
  const done = new Set(worked)
  return dayRuns([...worked, ...booked].sort()).map((run) => {
    let n = 0
    for (let ms = toUtc(run.from); ms <= toUtc(run.to); ms += DAY_MS) if (done.has(fromUtc(ms))) n += 1
    return { ...run, worked: n }
  })
}
