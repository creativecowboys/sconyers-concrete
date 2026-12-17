import Link from 'next/link'
import { JobJump } from './JobJump'
import { requireOffice } from '@/lib/admin/auth'
import { todayInGeorgia } from '@/lib/admin/format'
import { JOB_COLUMNS, type Job } from '@/lib/admin/types'
import JobCard from '../_components/JobCard'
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
  const showAll = (Array.isArray(params.all) ? params.all[0] : params.all) === '1'
  const deleted = Array.isArray(params.deleted) ? params.deleted[0] : params.deleted
  const bookingsLeft = (Array.isArray(params.bookings_left) ? params.bookings_left[0] : params.bookings_left) === '1'

  const supabase = await createClient()
  let request = supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .order('status')
    .order('start_date', { ascending: false, nullsFirst: false })
    .limit(200)

  if (!showAll) request = request.in('status', ['bidding', 'upcoming', 'active', 'on_hold'])

  const [{ data, error }, { data: crewRows }] = await Promise.all([
    request,
    supabase.from('crews').select('id, name'),
  ])
  const jobs = (data ?? []) as Job[]
  const today = todayInGeorgia()
  const crewName = new Map((crewRows ?? []).map((crew) => [crew.id, crew.name as string]))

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

      <div className="adm-card adm-mb">
        <JobJump jobs={jobs.map((job) => ({ id: job.id, name: job.name }))} />
        <div className="adm-btn-row adm-mt">
          <Link
            href={showAll ? '/admin/jobs' : '/admin/jobs?all=1'}
            className="adm-btn adm-btn-sm"
          >
            {showAll ? 'Hide finished jobs' : 'Show finished jobs'}
          </Link>
        </div>
      </div>

      {error ? (
        <div className="adm-note adm-note-bad">
          <strong>Could not load jobs.</strong> {error.message}
        </div>
      ) : jobs.length === 0 ? (
        <div className="adm-empty">
          {profile.role === 'office' ? (
            <>
              No jobs yet. <Link href="/admin/jobs/new">Add the first one.</Link>
            </>
          ) : (
            <>No jobs on the board yet. The office adds them.</>
          )}
        </div>
      ) : (
        <div className="adm-jobcards">
          {jobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              today={today}
              crewName={job.crew_id ? (crewName.get(job.crew_id) ?? 'Crew assigned') : null}
            />
          ))}
        </div>
      )}
    </>
  )
}
