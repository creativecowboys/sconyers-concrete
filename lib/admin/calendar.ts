/**
 * The home page calendar (Dave, Dec 14: "almost like Google Calendar"):
 * a month-style grid of weeks with bars for each job's duration and for each
 * run of days a crew is booked, plus the same data as a day-by-day list for
 * phones. Pure functions over "YYYY-MM-DD" strings.
 */

export type CalJob = {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
}

export type CalEvent = {
  id: string
  crew_id: string
  crew_name: string
  job_id: string | null
  job_name: string | null
  title: string
  starts_on: string
  ends_on: string | null
}

export type CalItem = {
  key: string
  kind: 'job' | 'crew'
  /** crew id for crew bars, job id for job bars: what the colour follows */
  colorKey: string
  label: string
  /** job page this item opens, if any */
  jobId: string | null
  /** index into `days`, inclusive */
  from: number
  to: number
  /** crew run that falls outside its job's start→finish */
  outside: boolean
  /** job bar cut by the edge of the grid (the job starts before / ends after) */
  clipStart?: boolean
  clipEnd?: boolean
}

export type WeekSegment = CalItem & {
  /** columns 0–6 within the week */
  col: number
  colEnd: number
  lane: number
  continuesLeft: boolean
  continuesRight: boolean
}

export type CalWeek = { days: string[]; segments: WeekSegment[]; lanes: number }

function toUtc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function addDaysIso(iso: string, n: number) {
  return new Date(toUtc(iso) + n * 86_400_000).toISOString().slice(0, 10)
}

export function weekdayIso(iso: string) {
  return new Date(toUtc(iso)).getUTCDay()
}

/** Sunday on/before `first` → Saturday on/after `last`, Google's week shape. */
export function gridDays(first: string, last: string) {
  const start = addDaysIso(first, -weekdayIso(first))
  const end = addDaysIso(last, 6 - weekdayIso(last))
  const days: string[] = []
  for (let d = start; d <= end; d = addDaysIso(d, 1)) days.push(d)
  return days
}

export function buildItems(days: string[], jobs: CalJob[], events: CalEvent[]): CalItem[] {
  const first = days[0]
  const last = days[days.length - 1]
  const index = new Map(days.map((d, i) => [d, i]))
  const jobById = new Map(jobs.map((j) => [j.id, j]))
  const items: CalItem[] = []

  for (const job of jobs) {
    if (!job.start_date || !job.end_date) continue
    if (job.start_date > last || job.end_date < first) continue
    const from = index.get(job.start_date < first ? first : job.start_date)!
    const to = index.get(job.end_date > last ? last : job.end_date)!
    items.push({ key: `job-${job.id}`, kind: 'job', colorKey: job.id, label: job.name, jobId: job.id, from, to, outside: false, clipStart: job.start_date < first, clipEnd: job.end_date > last })
  }

  // crew + (job or title) → booked day indexes
  const groups = new Map<string, { ev: CalEvent; days: Set<number> }>()
  for (const ev of events) {
    const key = `${ev.crew_id}|${ev.job_id ?? `t:${ev.title}`}`
    const group = groups.get(key) ?? { ev, days: new Set<number>() }
    const end = ev.ends_on && ev.ends_on >= ev.starts_on ? ev.ends_on : ev.starts_on
    for (let d = ev.starts_on < first ? first : ev.starts_on; d <= end && d <= last; d = addDaysIso(d, 1)) {
      group.days.add(index.get(d)!)
    }
    groups.set(key, group)
  }

  for (const [key, { ev, days: booked }] of groups) {
    if (booked.size === 0) continue
    const job = ev.job_id ? jobById.get(ev.job_id) : undefined
    const dated = Boolean(job?.start_date && job?.end_date)
    const isOutside = (i: number) => dated && (days[i] < job!.start_date! || days[i] > job!.end_date!)
    const label = `${ev.crew_name} · ${ev.job_name ?? ev.title}`
    const sorted = [...booked].sort((a, b) => a - b)
    let run: CalItem | null = null
    for (const i of sorted) {
      const out = isOutside(i)
      if (run && run.to === i - 1 && run.outside === out) {
        run.to = i
      } else {
        run = { key: `${key}|${i}`, kind: 'crew', colorKey: ev.crew_id, label, jobId: ev.job_id, from: i, to: i, outside: out }
        items.push(run)
      }
    }
  }

  return items.sort(
    (a, b) =>
      (a.kind === b.kind ? 0 : a.kind === 'job' ? -1 : 1) ||
      a.from - b.from ||
      b.to - b.from - (a.to - a.from) ||
      a.label.localeCompare(b.label)
  )
}

/** Cut items into week rows and stack them into lanes, like a month view. */
export function layoutWeeks(days: string[], items: CalItem[]): CalWeek[] {
  const weeks: CalWeek[] = []
  for (let w = 0; w < days.length; w += 7) {
    const lo = w
    const hi = w + 6
    const occupied: boolean[][] = []
    const segments: WeekSegment[] = []
    for (const item of items) {
      if (item.to < lo || item.from > hi) continue
      const col = Math.max(item.from, lo) - lo
      const colEnd = Math.min(item.to, hi) - lo
      let lane = 0
      while (occupied[lane]?.slice(col, colEnd + 1).some(Boolean)) lane += 1
      occupied[lane] ??= Array(7).fill(false)
      for (let c = col; c <= colEnd; c++) occupied[lane][c] = true
      segments.push({ ...item, col, colEnd, lane, continuesLeft: item.from < lo, continuesRight: item.to > hi })
    }
    weeks.push({ days: days.slice(lo, hi + 1), segments, lanes: occupied.length })
  }
  return weeks
}

/** For the phone list: what is on each day, in `listDays` order, empty days left out. */
export function agenda(days: string[], items: CalItem[], listDays: string[]) {
  const index = new Map(days.map((d, i) => [d, i]))
  return listDays
    .map((day) => {
      const i = index.get(day)
      if (i === undefined) return { day, entries: [] as { item: CalItem; note: string | null }[] }
      const entries = items
        .filter((item) => item.from <= i && item.to >= i)
        .filter((item) => item.kind === 'crew' || (item.from === i && !item.clipStart) || (item.to === i && !item.clipEnd))
        .map((item) => ({
          item,
          note:
            item.kind === 'job'
              ? item.from === i && item.to === i && !item.clipStart && !item.clipEnd
                ? 'Job starts and finishes'
                : item.from === i && !item.clipStart
                  ? 'Job starts'
                  : 'Job finishes'
              : item.outside
                ? 'Outside the job dates'
                : null,
        }))
      return { day, entries }
    })
    .filter((d) => d.entries.length > 0)
}
