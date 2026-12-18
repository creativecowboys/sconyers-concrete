import Link from 'next/link'
import { JobJump } from './JobJump'
import { requireOffice } from '@/lib/admin/auth'
import { todayInGeorgia } from '@/lib/admin/format'
import { JOB_COLUMNS, type Job } from '@/lib/admin/types'
import JobCard from '../_components/JobCard'
import QuickCrew from './QuickCrew'
import ScheduleDays from './ScheduleDays'
import { readAll } from '@/lib/admin/read-all'
import { rowDays } from '@/lib/admin/crew-range'
import { jobSpans } from '@/lib/admin/job-ranges'
import { lastWorkDay } from '@/lib/admin/job-ranges'
import { readRanges } from '@/lib/admin/job-ranges-server'
import { createClient } from '@/lib/supabase/server'

type Search = Record<string, string | string[] | undefined>

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  // Office only: crew logins don't see the job board or billing (Dave, Dec 17).
  const profile = await requireOffice()
  const params = await searchParams
  const deleted = Array.isArray(params.deleted) ? params.deleted[0] : params.deleted
  const bookingsLeft = (Array.isArray(params.bookings_left) ? params.bookings_left[0] : params.bookings_left) === '1'
  const one = (key: string) => (Array.isArray(params[key]) ? params[key]?.[0] : params[key]) as string | undefined
  // Set by the quick "Add a crew" on a card.
  const crewSaved = one('crew_saved')
  const crewProblem = one('crew_error')
  const crewJob = one('job')
  const added = Number(one('added'))

  const supabase = await createClient()
  // Open jobs up top; finished jobs drop into the Archive at the bottom (Dave,
  // Dec 17), notes and crew days kept.
  const [{ data, error }, { data: doneRows }, { data: crewRows }] = await Promise.all([
    supabase
      .from('jobs')
      .select(JOB_COLUMNS)
      .neq('status', 'complete')
      .order('status')
      .order('start_date', { ascending: false, nullsFirst: false })
      .limit(200),
    supabase
      .from('jobs')
      .select(JOB_COLUMNS)
      .eq('status', 'complete')
      .order('end_date', { ascending: false, nullsFirst: false })
      .limit(200),
    supabase.from('crews').select('id, name, active').order('name'),
  ])
  const openJobs = (data ?? []) as Job[]
  const archived = (doneRows ?? []) as Job[]
  const jobs = [...openJobs, ...archived]
  const today = todayInGeorgia()
  // Extra stretches of dates (job_date_ranges, Dec 17).
  const { byJob: moreDates } = await readRanges(supabase, jobs.map((j) => j.id))
  const crewName = new Map((crewRows ?? []).map((crew) => [crew.id, crew.name as string]))
  const activeCrews = ((crewRows ?? []) as { id: string; name: string; active: boolean }[])
    .filter((crew) => crew.active)
    .map(({ id, name }) => ({ id, name }))

  // Every crew booked on each job, not only the job's Crew line, so a crew
  // added from the card shows on it straight away.
  const { data: bookingRows } = jobs.length
    ? await readAll<{ job_id: string | null; crew_id: string; starts_on: string; ends_on: string | null }>((from, to) =>
        supabase
          .from('crew_events')
          .select('job_id, crew_id, starts_on, ends_on')
          .in('job_id', jobs.map((job) => job.id))
          .order('starts_on')
          .order('id')
          .range(from, to)
      )
    : { data: [] }
  // Each open job's stretches of work and the crews on each (Dave, Dec 18).
  const crewDays = new Map<string, Map<string, Set<string>>>()
  for (const row of (bookingRows ?? []) as { job_id: string | null; crew_id: string; starts_on: string; ends_on: string | null }[]) {
    if (!row.job_id) continue
    const byCrew = crewDays.get(row.job_id) ?? new Map<string, Set<string>>()
    const set = byCrew.get(row.crew_id) ?? new Set<string>()
    for (const d of rowDays(row)) set.add(d)
    byCrew.set(row.crew_id, set)
    crewDays.set(row.job_id, byCrew)
  }
  const stretches = (job: Job) =>
    jobSpans(job, moreDates.get(job.id) ?? []).map((span) => {
      const names = [...(crewDays.get(job.id) ?? new Map<string, Set<string>>())]
        .filter(([, days]) => [...days].some((d) => d >= span.start && d <= span.end))
        .map(([id]) => crewName.get(id) ?? 'Crew')
        .sort()
      return { ...span, crews: names }
    })
  const crewsOnJob = new Map<string, Set<string>>()
  for (const job of jobs) if (job.crew_id) crewsOnJob.set(job.id, new Set([job.crew_id]))
  for (const row of (bookingRows ?? []) as { job_id: string | null; crew_id: string }[]) {
    if (!row.job_id) continue
    const set = crewsOnJob.get(row.job_id) ?? new Set<string>()
    set.add(row.crew_id)
    crewsOnJob.set(row.job_id, set)
  }
  const crewLabel = (job: Job) => {
    const names = [...(crewsOnJob.get(job.id) ?? [])].map((id) => crewName.get(id) ?? 'Crew').sort()
    return names.length ? names.join(', ') : null
  }
  const crewJobName = crewJob ? jobs.find((job) => job.id === crewJob)?.name : undefined

  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Jobs</h1>
          <p>
            {profile.role === 'office'
              ? 'Every job in the system. Tap one to see the detail or edit it.'
              : 'Read-only. Tap a job to see the address, dates and notes.'}
          </p>
        </div>
        {profile.role === 'office' ? (
          <Link href="/admin/jobs/new" className="adm-btn adm-btn-primary">
            New job
          </Link>
        ) : null}
      </div>

      {deleted ? (
        <div className={`adm-note ${bookingsLeft ? 'adm-note-warn' : 'adm-note-ok'} adm-mb`}>
          <strong>{deleted.slice(0, 200)}</strong> is deleted.
          {bookingsLeft
            ? ' Some of its crew bookings did not come off the calendar. Tell Creative Cowboys.'
            : ' Its crew bookings came off the calendar.'}
        </div>
      ) : null}

      {crewJob ? daysNote((key) => one(key)) : null}
      {crewSaved ? (
        <div className="adm-note adm-note-ok adm-mb">
          <strong>{crewSaved.slice(0, 80)}</strong> is on {crewJobName ?? 'the job'}
          {added > 0 ? ` for ${added} ${added === 1 ? 'day' : 'days'}.` : '. It already had every one of those days.'}
        </div>
      ) : null}
      {crewProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>The crew was not added.</strong>{' '}
          {crewProblem === 'order'
            ? 'The finish was before the start.'
            : crewProblem === 'missing'
              ? 'Pick both a start and a finish.'
              : crewProblem === 'crew'
                ? 'Pick a crew.'
                : crewProblem === 'too-long'
                  ? 'That is more than three years of days. Check the finish.'
                  : 'Something went wrong. Try again.'}
        </div>
      ) : null}

      <div className="adm-card adm-mb">
        <JobJump jobs={jobs.map((job) => ({ id: job.id, name: job.name }))} />
        {archived.length ? (
          <div className="adm-btn-row adm-mt">
            <Link href="/admin/jobs?archive=1#archive" className="adm-btn adm-btn-sm">
              Archive ({archived.length})
            </Link>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="adm-note adm-note-bad">
          <strong>Could not load jobs.</strong> {error.message}
        </div>
      ) : openJobs.length === 0 ? (
        <div className="adm-empty">
          {profile.role === 'office' ? (
            <>
              {archived.length ? 'No open jobs. ' : 'No jobs yet. '}
              <Link href="/admin/jobs/new">{archived.length ? 'Add a new one.' : 'Add the first one.'}</Link>
            </>
          ) : (
            <>No jobs on the board yet. The office adds them.</>
          )}
        </div>
      ) : (
        <div className="adm-jobcards">
          {openJobs.map((job) => (
            <div key={job.id} id={`job-${job.id}`} className="adm-jobcard-wrap">
              <JobCard
                job={job}
                today={today}
                crewName={crewLabel(job)}
                lastDay={lastWorkDay(job, moreDates.get(job.id) ?? [])}
                moreRanges={moreDates.get(job.id)?.length ?? 0}
              />
              {stretches(job).length ? (
                <ul className="adm-jobcard-stretches">
                  {stretches(job).map((st) => (
                    <li key={st.start}>
                      <span className="adm-jobcard-stretch-dates">{shortSpan(st.start, st.end)}</span>
                      <span className="adm-muted"> · {st.crews.length ? st.crews.join(', ') : 'no crew yet'}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {job.status !== 'complete' ? (
                <ScheduleDays
                  jobId={job.id}
                  jobName={job.name}
                  hasDates={Boolean(job.start_date || job.end_date)}
                  crews={activeCrews}
                  from="board"
                  today={today}
                />
              ) : null}
              {job.status !== 'complete' ? (
                <QuickCrew
                  jobId={job.id}
                  jobName={job.name}
                  start={job.start_date}
                  end={lastWorkDay(job, moreDates.get(job.id) ?? [])}
                  today={today}
                  crews={activeCrews}
                />
              ) : null}
            </div>
          ))}
        </div>
      )}

      {archived.length ? (
        <details className="adm-archive adm-mt-lg" id="archive" open={one('archive') === '1' || one('all') === '1'}>
          <summary>
            <span className="adm-archive-title">Archive</span>
            <span className="adm-muted">
              {archived.length} finished {archived.length === 1 ? 'job' : 'jobs'}. Notes and crew days are kept.
            </span>
          </summary>
          <div className="adm-jobcards adm-mt">
            {archived.map((job) => (
              <div key={job.id} id={`job-${job.id}`} className="adm-jobcard-wrap">
                <JobCard
                  job={job}
                  today={today}
                  crewName={crewLabel(job)}
                  lastDay={lastWorkDay(job, moreDates.get(job.id) ?? [])}
                  moreRanges={moreDates.get(job.id)?.length ?? 0}
                />
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </>
  )
}

/** The line after "Schedule days" saves (Dec 18). */
function daysNote(get: (key: string) => string | undefined) {
  const added = get('days_added')
  const moved = get('days_moved')
  const problem = get('days_error')
  if (problem) {
    const text =
      problem === 'order'
        ? 'The finish was before the start.'
        : problem === 'missing'
          ? 'Pick a start date.'
          : problem === 'too-long'
            ? 'That is more than three years of days.'
            : problem === 'ranges-db'
              ? 'Adding more dates to a job needs a one-time database update first. Ask Creative Cowboys for it.'
              : problem === 'crew-move'
                ? 'The dates saved, but the crews’ days did not all change. Use Change dates on each crew below.'
                : 'Try again.'
    return (
      <div className="adm-note adm-note-warn adm-mb">
        <strong>The days did not save.</strong> {text}
      </div>
    )
  }
  if (added) {
    const n = Number(get('crew_days') ?? 0)
    return (
      <div className="adm-note adm-note-ok adm-mb">
        <strong>Days added.</strong> The job keeps its other dates.
        {n > 0 ? ` ${n} crew day${n === 1 ? '' : 's'} booked.` : ' No crew was booked on them; pick a crew next time to book one.'}
      </div>
    )
  }
  if (moved) {
    return (
      <div className="adm-note adm-note-ok adm-mb">
        <strong>Job moved to the new dates.</strong> Its crews moved with it.
      </div>
    )
  }
  return null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 21" or "Dec 28 – Dec 31". */
function shortSpan(start: string, end: string) {
  const one = (iso: string) => {
    const [, m, d] = iso.split('-').map(Number)
    return `${MONTHS[m - 1]} ${d}`
  }
  return end > start ? `${one(start)} – ${one(end)}` : one(start)
}
