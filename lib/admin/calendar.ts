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
  /** Every stretch of work on the job, when it has more than its own start /
   *  finish (Dave, Dec 17: "add more days like if they took a break"). Left
   *  out = just the job's own dates. */
  spans?: { start: string; end: string }[]
}

/** The job's stretches of work. A start with no finish is one day (Dec 17). */
function spansOf(job: CalJob): { start: string; end: string }[] {
  if (job.spans?.length) return job.spans
  const start = job.start_date ?? job.end_date
  if (!start) return []
  return [{ start, end: job.end_date && job.end_date >= start ? job.end_date : start }]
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
  /** job id (or crew+title for entries not tied to a job): bars in one group
   *  stay together, the job's bar on top and its crews right under it */
  group: string
  /** job bar for a job with no start/finish set: spans its crews' days only */
  undated?: boolean
  /** job bars: the job's own start and finish, which may be off the grid */
  start?: string
  end?: string
  /** crew id for crew bars, job id for job bars: what the colour follows */
  colorKey: string
  label: string
  /** job page this item opens, if any */
  jobId: string | null
  /** crew bars on a dated job whose last booked day is not the job's finish:
   *  "2 days over" / "1 day under", weekends counted (Dave, Dec 17). On a job
   *  bar: where the last of its crews finishes against the job's finish. */
  offBy?: string
  /** job bars: days in the bar marked as rain days (Dave, Dec 17), painted red */
  rain?: string[]
  /** index into `days`, inclusive */
  from: number
  to: number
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

/** The box drawn behind a job bar and its crews so they read as one thing. */
export type GroupBox = { group: string; col: number; colEnd: number; lane: number; height: number }

export type CalWeek = { days: string[]; segments: WeekSegment[]; boxes: GroupBox[]; lanes: number }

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

/** A crew booking's dates, enough to find where the crew's run on a job ends. */
export type CalBooking = Pick<CalEvent, 'crew_id' | 'job_id' | 'starts_on' | 'ends_on'>

/**
 * How far a crew's last booked day on a job lands from the job's finish, in
 * days (weekends count, Dave, Dec 17), as Dave asked for it: "say in
 * parenthesis over or under how many days". Null when it finishes with the job.
 */
export function crewOffBy(crewEnd: string, jobEnd: string): string | null {
  if (crewEnd === jobEnd) return null
  const over = crewEnd > jobEnd
  const n = Math.abs(Math.round((Date.UTC(...ymd(crewEnd)) - Date.UTC(...ymd(jobEnd))) / 86_400_000))
  if (n === 0) return null
  return `${n} ${n === 1 ? 'day' : 'days'} ${over ? 'over' : 'under'}`
}

/**
 * `later` is bookings past the end of the grid for the same jobs: only used to
 * find where each crew's run really ends, so a crew that carries on past the
 * 30 days is not called short.
 */
export function buildItems(days: string[], jobs: CalJob[], events: CalEvent[], later: CalBooking[] = []): CalItem[] {
  const first = days[0]
  const last = days[days.length - 1]
  const index = new Map(days.map((d, i) => [d, i]))
  const items: CalItem[] = []

  // job id → the last day of work, across all its stretches
  const jobEnd = new Map<string, string>()
  // job id → key of the bar for its last stretch (days over / under go there)
  const lastBar = new Map<string, string>()
  for (const job of jobs) {
    const spans = spansOf(job)
    spans.forEach((span, n) => {
      if (span.end > (jobEnd.get(job.id) ?? '')) {
        jobEnd.set(job.id, span.end)
        lastBar.set(job.id, n === 0 ? `job-${job.id}` : `job-${job.id}-${n}`)
      }
      if (span.start > last || span.end < first) return
      const from = index.get(span.start < first ? first : span.start)!
      const to = index.get(span.end > last ? last : span.end)!
      items.push({ key: n === 0 ? `job-${job.id}` : `job-${job.id}-${n}`, kind: 'job', group: job.id, colorKey: job.id, label: job.name, jobId: job.id, from, to, clipStart: span.start < first, clipEnd: span.end > last, start: span.start, end: span.end })
    })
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

  // crew|job → the last day that crew is booked on that job, anywhere
  const crewEnd = new Map<string, string>()
  for (const ev of [...events, ...later]) {
    if (!ev.job_id) continue
    const key = `${ev.crew_id}|${ev.job_id}`
    const end = ev.ends_on && ev.ends_on >= ev.starts_on ? ev.ends_on : ev.starts_on
    if (end > (crewEnd.get(key) ?? '')) crewEnd.set(key, end)
  }

  // The job's own over / under, next to its name (Dave, Dec 17: "on the name
  // of the job on the calendar view, i need the days the job that went over
  // under"): where the last crew on it finishes against the job's finish.
  const lastCrewDay = new Map<string, string>()
  for (const [key, end] of crewEnd) {
    const jobId = key.slice(key.indexOf('|') + 1)
    if (end > (lastCrewDay.get(jobId) ?? '')) lastCrewDay.set(jobId, end)
  }
  for (const item of items) {
    if (item.kind !== 'job' || !item.jobId) continue
    // With more than one stretch, only the last one carries the over / under.
    if (lastBar.get(item.jobId) !== item.key) continue
    const finish = jobEnd.get(item.jobId)
    const last = lastCrewDay.get(item.jobId)
    const offBy = finish && last ? crewOffBy(last, finish) : null
    if (offBy) item.offBy = offBy
  }

  for (const [key, { ev, days: booked }] of groups) {
    if (booked.size === 0) continue
    const group = ev.job_id ?? `t:${ev.crew_id}|${ev.title}`
    // The job's name on the crew bar too (Josh, Dec 18: "it doesn't show what
    // job they are on in schedule until I click on them").
    const label = `${ev.crew_name} · ${ev.job_id ? (ev.job_name ?? ev.title) : ev.title}`
    const finish = ev.job_id ? jobEnd.get(ev.job_id) : undefined
    const crewLast = ev.job_id ? crewEnd.get(`${ev.crew_id}|${ev.job_id}`) : undefined
    const offBy = finish && crewLast ? crewOffBy(crewLast, finish) ?? undefined : undefined
    const sorted = [...booked].sort((a, b) => a - b)
    let run: CalItem | null = null
    for (const i of sorted) {
      if (run && run.to === i - 1) {
        run.to = i
      } else {
        run = { key: `${key}|${i}`, kind: 'crew', group, colorKey: ev.crew_id, label, jobId: ev.job_id, from: i, to: i, ...(offBy ? { offBy } : {}) }
        items.push(run)
      }
    }
  }

  // A job with crews booked but no start/finish still gets a header bar, over
  // the days its crews cover, so the crews sit under a job name.
  const shown = new Set(items.filter((i) => i.kind === 'job').map((i) => i.group))
  const spans = new Map<string, { name: string; from: number; to: number }>()
  for (const item of items) {
    if (item.kind !== 'crew' || !item.jobId || shown.has(item.group)) continue
    const ev = [...groups.values()].find((g) => g.ev.job_id === item.jobId)!.ev
    const span = spans.get(item.group) ?? { name: ev.job_name ?? 'Job', from: item.from, to: item.to }
    span.from = Math.min(span.from, item.from)
    span.to = Math.max(span.to, item.to)
    spans.set(item.group, span)
  }
  for (const [id, span] of spans) {
    items.push({ key: `job-${id}`, kind: 'job', group: id, colorKey: id, label: span.name, jobId: id, from: span.from, to: span.to, undated: true })
  }

  // Groups in order of their first day; inside a group the job bar first.
  const groupStart = new Map<string, number>()
  for (const item of items) groupStart.set(item.group, Math.min(groupStart.get(item.group) ?? Infinity, item.from))
  return items.sort(
    (a, b) =>
      groupStart.get(a.group)! - groupStart.get(b.group)! ||
      a.group.localeCompare(b.group) ||
      (a.kind === b.kind ? 0 : a.kind === 'job' ? -1 : 1) ||
      a.from - b.from ||
      a.label.localeCompare(b.label)
  )
}

/**
 * Cut items into week rows and stack them into lanes, like a month view, but
 * keep each job's group together: the job bar on its own lane with its crews
 * on the lanes right under it. Groups that don't share days can sit side by
 * side on the same lanes.
 */
export function layoutWeeks(days: string[], items: CalItem[]): CalWeek[] {
  const weeks: CalWeek[] = []
  for (let w = 0; w < days.length; w += 7) {
    const lo = w
    const hi = w + 6
    const occupied: boolean[][] = []
    const segments: WeekSegment[] = []
    const boxes: GroupBox[] = []

    const groups: CalItem[][] = []
    for (const item of items) {
      if (item.to < lo || item.from > hi) continue
      const last = groups[groups.length - 1]
      if (last && last[0].group === item.group) last.push(item)
      else groups.push([item])
    }

    for (const group of groups) {
      // lay the group out on its own little grid first
      const local: boolean[][] = []
      const placed: { item: CalItem; col: number; colEnd: number; lane: number }[] = []
      for (const item of group) {
        const col = Math.max(item.from, lo) - lo
        const colEnd = Math.min(item.to, hi) - lo
        // the job bar owns lane 0; crews start on lane 1
        let lane = item.kind === 'job' || group[0].kind !== 'job' ? 0 : 1
        while (local[lane]?.slice(col, colEnd + 1).some(Boolean)) lane += 1
        local[lane] ??= Array(7).fill(false)
        for (let c = col; c <= colEnd; c++) local[lane][c] = true
        placed.push({ item, col, colEnd, lane })
      }
      const height = local.length
      const gLo = Math.min(...placed.map((p) => p.col))
      const gHi = Math.max(...placed.map((p) => p.colEnd))
      // then drop the whole block at the first rows where it fits
      let base = 0
      const free = (b: number) => {
        for (let r = b; r < b + height; r++) if (occupied[r]?.slice(gLo, gHi + 1).some(Boolean)) return false
        return true
      }
      while (!free(base)) base += 1
      for (let r = base; r < base + height; r++) {
        occupied[r] ??= Array(7).fill(false)
        for (let c = gLo; c <= gHi; c++) occupied[r][c] = true
      }
      if (group[0].kind === 'job' && group.length > 1) {
        boxes.push({ group: group[0].group, col: gLo, colEnd: gHi, lane: base, height })
      }
      for (const { item, col, colEnd, lane } of placed) {
        segments.push({ ...item, col, colEnd, lane: base + lane, continuesLeft: item.from < lo, continuesRight: item.to > hi })
      }
    }
    weeks.push({ days: days.slice(lo, hi + 1), segments, boxes, lanes: occupied.length })
  }
  return weeks
}

export type AgendaGroup = {
  group: string
  /** the job's bar, when the job is on this day */
  job: CalItem | null
  /** "Starts", "Day 3 of 10", "Finishes", "No dates set" */
  note: string | null
  crews: CalItem[]
}

/**
 * For the phone list: each day, every job that is on that day with the crews
 * booked on it right under it, in `listDays` order, empty days left out.
 */
export function agenda(days: string[], items: CalItem[], listDays: string[]) {
  const index = new Map(days.map((d, i) => [d, i]))
  return listDays
    .map((day) => {
      const i = index.get(day)
      const groups: AgendaGroup[] = []
      if (i === undefined) return { day, groups }
      for (const item of items) {
        if (item.from > i || item.to < i) continue
        // an undated job only shows as a header over its crews
        if (item.kind === 'job' && item.undated) continue
        let g = groups.find((x) => x.group === item.group)
        if (!g) {
          g = { group: item.group, job: null, note: null, crews: [] }
          groups.push(g)
        }
        if (item.kind === 'job') {
          g.job = item
          g.note = jobNote(day, item)
        } else {
          g.crews.push(item)
        }
      }
      for (const g of groups) {
        if (g.job || !g.crews[0].jobId) continue
        const header = items.find((x) => x.kind === 'job' && x.group === g.group)
        if (header) {
          g.job = header
          g.note = header.undated ? 'No dates set' : null
        }
      }
      return { day, groups }
    })
    .filter((d) => d.groups.length > 0)
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.UTC(...ymd(b)) - Date.UTC(...ymd(a))) / 86_400_000)
}
function ymd(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m - 1, d]
}

function jobNote(day: string, job: CalItem) {
  if (!job.start || !job.end) return null
  if (job.start === job.end) return 'Starts and finishes'
  if (day === job.start) return 'Starts'
  if (day === job.end) return 'Finishes'
  return `Day ${daysBetween(job.start, day) + 1} of ${daysBetween(job.start, job.end) + 1}`
}
