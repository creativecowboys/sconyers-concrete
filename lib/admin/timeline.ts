/**
 * The home page's job timeline: each job's duration as a bar, and under it a
 * block for every run of days a crew is booked on that job, so the office can
 * see at a glance whether the crew bookings line up with the job dates.
 *
 * Pure functions over "YYYY-MM-DD" strings (string comparison is date order).
 */


export type TimelineJob = {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
}

export type TimelineEvent = {
  job_id: string | null
  crew_id: string
  crew_name: string
  starts_on: string
  ends_on: string | null
}

/** A run of consecutive window days, as indexes into the window (inclusive). */
export type Span = { from: number; to: number }

export type CrewLane = {
  crewId: string
  crewName: string
  /** Each run of booked days; `outside` when the run falls outside the job's dates. */
  blocks: (Span & { outside: boolean })[]
}

export type TimelineRow = {
  job: TimelineJob
  /** The job's start→finish clipped to the window, or null if none of it shows. */
  bar: (Span & { startsBefore: boolean; endsAfter: boolean }) | null
  /** No start or no finish date: nothing to line the crews up against. */
  undated: boolean
  lanes: CrewLane[]
  /** Booked crew-days (in the window) outside the job's dates. */
  outsideDays: number
  /** Weekdays (in the window) inside the job's dates with no crew booked. */
  openWeekdays: number
}

/** Same rule as week.ts daysCovered (kept local so tests import one file). */
function covered(startsOn: string, endsOn: string | null, days: string[]) {
  const end = endsOn && endsOn >= startsOn ? endsOn : startsOn
  return days.filter((day) => day >= startsOn && day <= end)
}

function weekday(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** Group sorted indexes into runs, splitting wherever `key` changes. */
function runs<T>(indexes: number[], key: (index: number) => T) {
  const out: (Span & { key: T })[] = []
  for (const index of indexes) {
    const last = out[out.length - 1]
    const k = key(index)
    if (last && last.to === index - 1 && last.key === k) last.to = index
    else out.push({ from: index, to: index, key: k })
  }
  return out
}

export function buildTimeline(
  days: string[],
  jobs: TimelineJob[],
  events: TimelineEvent[]
): TimelineRow[] {
  const first = days[0]
  const last = days[days.length - 1]

  return jobs.map((job) => {
    const undated = !job.start_date || !job.end_date
    const inJob = (day: string) =>
      !undated && day >= (job.start_date as string) && day <= (job.end_date as string)

    let bar: TimelineRow['bar'] = null
    if (!undated && job.start_date! <= last && job.end_date! >= first) {
      const from = days.findIndex((day) => day >= job.start_date!)
      let to = days.length - 1
      for (let i = days.length - 1; i >= 0; i--) {
        if (days[i] <= job.end_date!) {
          to = i
          break
        }
      }
      bar = { from, to, startsBefore: job.start_date! < first, endsAfter: job.end_date! > last }
    }

    // crew → set of window indexes booked on this job
    const booked = new Map<string, { name: string; indexes: Set<number> }>()
    for (const event of events) {
      if (event.job_id !== job.id) continue
      const entry = booked.get(event.crew_id) ?? { name: event.crew_name, indexes: new Set<number>() }
      for (const day of covered(event.starts_on, event.ends_on, days)) entry.indexes.add(days.indexOf(day))
      booked.set(event.crew_id, entry)
    }

    let outsideDays = 0
    const lanes: CrewLane[] = []
    for (const [crewId, { name, indexes }] of booked) {
      if (indexes.size === 0) continue
      const sorted = [...indexes].sort((a, b) => a - b)
      // With no job dates there is nothing to be "outside" of.
      const blocks = runs(sorted, (i) => !undated && !inJob(days[i])).map(({ from, to, key }) => ({
        from,
        to,
        outside: key,
      }))
      outsideDays += blocks.filter((b) => b.outside).reduce((sum, b) => sum + b.to - b.from + 1, 0)
      lanes.push({ crewId, crewName: name, blocks })
    }
    lanes.sort((a, b) => a.blocks[0].from - b.blocks[0].from || a.crewName.localeCompare(b.crewName))

    let openWeekdays = 0
    days.forEach((day, i) => {
      const wd = weekday(day)
      if (wd === 0 || wd === 6 || !inJob(day)) return
      if (!lanes.some((lane) => lane.blocks.some((b) => i >= b.from && i <= b.to))) openWeekdays += 1
    })

    return { job, bar, undated, lanes, outsideDays, openWeekdays }
  })
}
