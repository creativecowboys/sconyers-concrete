import Link from 'next/link'
import { displayName, requireProfile } from '@/lib/admin/auth'
import { signDocumentUrls } from '@/lib/admin/docs-server'
import { todayInGeorgia } from '@/lib/admin/format'
import { assessJobs, type JobRow, type ScheduleRow } from '@/lib/admin/job-health'
import { summarize, type SovInput, type SovSummary } from '@/lib/admin/sov'
import type { DocumentRow } from '@/lib/admin/types'
import { createClient } from '@/lib/supabase/server'
import DocsCard from './_components/DocsCard'
import Icon, { type IconName } from './_components/Icons'
import JobHealthPanel from './_components/JobHealthPanel'
import HomeCalendar from './_components/HomeCalendar'
import CalendarScheduler, { type SchedCrew, type SchedJob } from './_components/CalendarScheduler'
import { buildItems, gridDays, type CalBooking, type CalEvent, type CalItem, type CalJob } from '@/lib/admin/calendar'
import { addDays } from '@/lib/admin/week'
import { rainDaysFor, rainIndex, type RainRow } from '@/lib/admin/rain'
import { jobSpans } from '@/lib/admin/job-ranges'
import { readRanges } from '@/lib/admin/job-ranges-server'

type Search = Record<string, string | string[] | undefined>

export default async function AdminHome({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  const profile = await requireProfile()
  const params = await searchParams
  const denied = params.denied

  const supabase = await createClient()
  const office = profile.role === 'office'

  // Job health: day-rate jobs measure crew days on site vs days
  // planned; 80/20 jobs measure SOV % complete vs the schedule.
  // "Today" is Georgia's today — a 9pm upload must not roll into tomorrow.
  const today = todayInGeorgia()
  const { data: activeRows } = office ? await supabase
    .from('jobs')
    .select(
      'id, name, status, start_date, end_date, job_type, day_rate_cents, days_bid, contract_cents, crew_share_pct'
    )
    .eq('status', 'active')
    .order('name')
    .limit(200) : { data: [] }
  const activeList = (activeRows ?? []) as JobRow[]
  const activeIds = activeList.map((job) => job.id)
  const sovJobIds = activeList
    .filter((job) => job.job_type === 'eighty_twenty')
    .map((job) => job.id)

  // The Docs card shows the newest five; `count` is the whole folder, so the
  // card knows whether to offer "See all".
  const [schedule, sovResult, docsResult] = await Promise.all([
    activeIds.length
      ? supabase
          .from('crew_events')
          .select('job_id, starts_on, ends_on, crews(name)')
          .in('job_id', activeIds)
          .lte('starts_on', today)
          .limit(2000)
      : Promise.resolve({ data: [] as ScheduleRow[] }),
    sovJobIds.length
      ? supabase
          .from('sov_lines')
          .select(
            'job_id, scheduled_value_cents, previous_completed_cents, this_period_cents, stored_cents, retainage_pct'
          )
          .in('job_id', sovJobIds)
          .limit(5000)
      : Promise.resolve({ data: [] as (SovInput & { job_id: string })[] }),
    supabase
      .from('documents')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(5),
  ])

  const scheduleRows = (schedule.data ?? []) as unknown as ScheduleRow[]

  // SOV lines rolled up per 80/20 job. A job with no lines is left out of the
  // map on purpose — the widget says "No SOV yet" for it.
  const sovLinesByJob = new Map<string, SovInput[]>()
  for (const row of (sovResult.data ?? []) as (SovInput & { job_id: string })[]) {
    const list = sovLinesByJob.get(row.job_id) ?? []
    list.push(row)
    sovLinesByJob.set(row.job_id, list)
  }
  const sovByJob = new Map<string, SovSummary>()
  for (const [jobId, lines] of sovLinesByJob) sovByJob.set(jobId, summarize(lines))

  // Which crews have been on each job. Dave, Sep 9: the widget should say who is
  // on what, and the date the crew is expected to be done.
  const crewsByJob = new Map<string, Set<string>>()
  for (const row of scheduleRows) {
    const crewName = row.crews?.name
    if (!row.job_id || !crewName) continue
    let names = crewsByJob.get(row.job_id)
    if (!names) {
      names = new Set()
      crewsByJob.set(row.job_id, names)
    }
    names.add(crewName)
  }
  const endDateById = new Map(activeList.map((job) => [job.id, job.end_date]))

  const health = assessJobs(activeList, scheduleRows, today, sovByJob).map((job) => {
    const end = endDateById.get(job.id) ?? null
    return {
      ...job,
      crews: [...(crewsByJob.get(job.id) ?? [])].sort(),
      due: end ? { date: end, past: end < today } : null,
    }
  })

  // Home calendar (office): always the next 30 days from today (Georgia), so
  // it rolls forward on its own. Laid out in whole Sunday–Saturday weeks.
  const windowDays = Array.from({ length: 30 }, (_, i) => addDays(today, i))
  const calendarDays = gridDays(windowDays[0], windowDays[29])
  // Crew logins get the same calendar, to look at only (Dave, Dec 17).
  const [{ items: calendarItems, rainAll }, picker] = office
    ? await Promise.all([loadCalendar(supabase, calendarDays, today), loadPicker(supabase)])
    : [await loadCalendar(supabase, calendarDays, today), { crews: [], jobs: [] }]
  const schedNote = office ? scheduleNote(params) : null

  const docs = (docsResult.data ?? []) as DocumentRow[]
  const docsTotal = docsResult.count ?? docs.length
  const docUrls = await signDocumentUrls(supabase, docs)

  return (
    <>
      <div className="adm-page-head">
        <div>
          <p className="adm-eyebrow">{formatLongDate(today)}</p>
          <h1>Howdy, {displayName(profile).split(' ')[0]}</h1>
          <p>
            {office
              ? 'Create jobs, check on the crews and keep the photos moving.'
              : 'Check the schedule, open the drawings and send in photos.'}
          </p>
        </div>
      </div>

      {denied ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>Office only.</strong> That page is limited to office staff. If
          you need it, ask Heather to change your access.
        </div>
      ) : null}

      {/* The everyday jobs, one tap each. Upload stays the page's one red thing. */}
      <div className="adm-tiles" role="list">
        <Tile href="/admin/upload" icon="upload" title="Upload photos" sub="Jobsite photos or video" primary />
        {office ? (
          <>
            <Tile href="/admin/jobs" icon="jobs" title="Jobs" sub="Look up a job" />
            <Tile href="/admin/media" icon="photos" title="Photo library" sub="Everything on file" />
            <Tile href="/admin/jobs/new" icon="plus" title="New job" sub="Add it to the list" />
            <Tile href="/admin/schedule" icon="calendar" title="Crew schedule" sub="Who is where this week" />
          </>
        ) : (
          <Tile href="/admin/docs" icon="docs" title="Drawings" sub="Drawing sets and shared files" />
        )}
      </div>

      {schedNote ? (
        <div className={`adm-note adm-note-${schedNote.tone} adm-mb`} role="status">
          {schedNote.text}
        </div>
      ) : null}

      {office ? (
        <CalendarScheduler crews={picker.crews} jobs={picker.jobs} today={today}>
          <HomeCalendar days={calendarDays} windowDays={windowDays} items={calendarItems} today={today} rainAll={rainAll} />
        </CalendarScheduler>
      ) : (
        <HomeCalendar days={calendarDays} windowDays={windowDays} items={calendarItems} today={today} rainAll={rainAll} readOnly />
      )}

      <div className="adm-home-cols">
        {/* Job health carries billing (SOV, days bid): office only. */}
        {office ? <JobHealthPanel jobs={health} /> : null}
        <DocsCard docs={docs} total={docsTotal} signed={docUrls} />
      </div>

      <div className="adm-note adm-mt-lg">
        <strong>Photos are on file the moment you send them.</strong> There is
        no review queue — whoever takes the picture is the one who decides it is
        worth keeping. Marking one for the Google listing puts it in a queue the
        office works; the listing itself is still waiting on the verification
        video at 2290 Strawn Rd.
      </div>
    </>
  )
}

/**
 * Active and upcoming jobs (for their duration bars) and every crew booking
 * in the grid's weeks, with crew and job names.
 */
async function loadCalendar(
  supabase: Awaited<ReturnType<typeof createClient>>,
  days: string[],
  today: string
): Promise<{ items: CalItem[]; rainAll: string[] }> {
  const first = days[0]
  const last = days[days.length - 1]
  const [{ data: jobRows }, { data: eventRows }, rainResult] = await Promise.all([
    supabase
      .from('jobs')
      .select('id, name, start_date, end_date')
      .in('status', ['active', 'upcoming'])
      .limit(200),
    supabase
      .from('crew_events')
      .select('id, crew_id, job_id, title, starts_on, ends_on, crews(name), jobs(name, start_date)')
      .lte('starts_on', last)
      .or(`ends_on.gte.${first},starts_on.gte.${first}`)
      .limit(3000),
    // Rain days (Dave, Dec 17). Until the rain_days table exists this errors;
    // the calendar then just shows none.
    supabase.from('rain_days').select('day, job_id').gte('day', first).lte('day', last).limit(3000),
  ])
  if (rainResult.error) console.error('[admin] rain days read failed:', rainResult.error.message)
  // Extra stretches of work (Dave, Dec 17), so a job back after a break shows
  // again on its new dates.
  const { byJob: extras } = await readRanges(supabase, ((jobRows ?? []) as CalJob[]).map((j) => j.id))
  const calJobs: CalJob[] = ((jobRows ?? []) as CalJob[]).map((job) => {
    const more = extras.get(job.id)
    return more?.length ? { ...job, spans: jobSpans(job, more) } : job
  })
  const rain = rainIndex((rainResult.error ? [] : rainResult.data ?? []) as RainRow[])
  // Bookings past the grid on these jobs, only to tell where each crew's run
  // ends, so the calendar can say "(2 days over)" / "(1 day under)".
  const jobIds = calJobs.filter((j) => j.start_date || j.end_date || j.spans?.length).map((j) => j.id)
  const { data: laterRows } = jobIds.length
    ? await supabase
        .from('crew_events')
        .select('crew_id, job_id, starts_on, ends_on')
        .in('job_id', jobIds)
        .gt('starts_on', last)
        .order('starts_on', { ascending: false })
        .limit(2000)
    : { data: [] }
  const events: CalEvent[] = ((eventRows ?? []) as unknown as {
    id: string
    crew_id: string
    job_id: string | null
    title: string
    starts_on: string
    ends_on: string | null
    crews: { name: string } | null
    jobs: { name: string; start_date: string | null } | null
  }[]).filter(
    // A job whose dates were cleared (Dave, Dec 17: "keep the job active on
    // the job board, but not go on the home page calendar") keeps its days
    // already worked for billing; they stay off the greyed days before today.
    (row) => !(row.jobs && !row.jobs.start_date && (row.ends_on ?? row.starts_on) < today)
  ).map((row) => ({
    id: row.id,
    crew_id: row.crew_id,
    crew_name: row.crews?.name ?? 'Crew',
    job_id: row.job_id,
    job_name: row.jobs?.name ?? null,
    title: row.title,
    starts_on: row.starts_on,
    ends_on: row.ends_on,
  }))
  const items = buildItems(days, calJobs, events, (laterRows ?? []) as CalBooking[])
  for (const item of items) {
    if (item.kind !== 'job' || !item.jobId) continue
    const hits = rainDaysFor(rain, item.jobId, days.slice(item.from, item.to + 1))
    if (hits.length) item.rain = hits
  }
  return { items, rainAll: [...rain.all].sort() }
}

/** Crews and open jobs for the click-a-day scheduler's pickers. */
async function loadPicker(
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<{ crews: SchedCrew[]; jobs: SchedJob[] }> {
  const [{ data: crews }, { data: jobs }] = await Promise.all([
    supabase.from('crews').select('id, name').eq('active', true).order('name'),
    supabase
      .from('jobs')
      .select('id, name, status, start_date, end_date, crew_id')
      .in('status', ['active', 'upcoming', 'bidding', 'on_hold'])
      .order('name')
      .limit(300),
  ])
  // Jobs with more dates (job_date_ranges): crews default to the last day of
  // work, and booking leaves the breaks off.
  const list = (jobs ?? []) as SchedJob[]
  const { byJob } = await readRanges(supabase, list.map((j) => j.id))
  return {
    crews: (crews ?? []) as SchedCrew[],
    jobs: list.map((job) => {
      const more = byJob.get(job.id)
      if (!more?.length) return job
      const spans = jobSpans(job, more)
      return { ...job, last_day: spans.reduce((m, s) => (s.end > m ? s.end : m), spans[0].end), has_breaks: spans.length > 1 }
    }),
  }
}

const SCHED_ERRORS: Record<string, string> = {
  dates: 'Those dates did not work — the finish has to be on or after the start.',
  crew: 'Pick a crew.',
  job: 'Pick the job the crew is on. If it just got deleted, reload the page.',
  name: 'Give the new job a name.',
  'too-long': 'That is more than a year of days. Pick a shorter span.',
  save: 'Could not save that. Try again; if it keeps failing, tell Creative Cowboys.',
  'rain-db': 'Rain days need a one-time database update before they can save. Ask Creative Cowboys for it.',
}

/** The result line after the scheduler saves, from the redirect's query. */
function scheduleNote(params: Search): { tone: 'ok' | 'bad'; text: string } | null {
  const one = (key: string) => {
    const v = params[key]
    return Array.isArray(v) ? v[0] : v
  }
  const error = one('sched_error')
  if (error) return { tone: 'bad', text: SCHED_ERRORS[error] ?? SCHED_ERRORS.save }
  const booked = Number(one('booked'))
  if (booked > 0) return { tone: 'ok', text: `Crew booked for ${booked} day${booked === 1 ? '' : 's'}. It is on their calendar feed too.` }
  if (one('booked') === '0') return { tone: 'ok', text: 'That crew already had every one of those days on this job.' }
  if (one('job_saved')) return { tone: 'ok', text: 'Job dates saved.' }
  const rained = Number(one('rain'))
  if (one('rain') !== undefined) {
    return rained > 0
      ? { tone: 'ok', text: `Rain day saved for ${rained} day${rained === 1 ? '' : 's'}. It shows red on the calendar.` }
      : { tone: 'ok', text: 'Those days were already marked as rain days.' }
  }
  const cleared = one('rain_cleared')
  if (cleared !== undefined) {
    const n = Number(cleared)
    return { tone: 'ok', text: n > 0 ? `Rain taken off ${n} day${n === 1 ? '' : 's'}.` : 'There was no rain marked on those days.' }
  }
  return null
}

/** "Monday, December 14" from a Georgia YYYY-MM-DD. */
function formatLongDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

function Tile({
  href,
  icon,
  title,
  sub,
  primary,
}: {
  href: string
  icon: IconName
  title: string
  sub: string
  primary?: boolean
}) {
  return (
    <Link href={href} className={primary ? 'adm-tile adm-tile-primary' : 'adm-tile'} role="listitem">
      <span className="adm-tile-icon">
        <Icon name={icon} />
      </span>
      <span className="adm-tile-text">
        <strong>{title}</strong>
        <small>{sub}</small>
      </span>
    </Link>
  )
}
