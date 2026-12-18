/**
 * Crew schedule derived from the job screen.
 *
 * Dave, Sep 9 2026: "when he is making a job, we need to be able to assign a
 * team or crew at that screen." So a job carries `crew_id`, and saving a job
 * with a crew, a start date and a finish date writes one `crew_events` row
 * per day across that span, weekends included (Dave, Dec 17). That is exactly the unit the home
 * widget counts as a day on site, and it puts every day on the crew's
 * subscribed calendar as its own all-day entry.
 *
 * Everything in here is pure so it can be unit-tested without a database. The
 * Supabase writes live in app/admin/jobs/actions.ts.
 */


/**
 * About three years of days (Dec 18: "some jobs may take a year"). A finish date typed as 2099 would otherwise write
 * tens of thousands of rows; past this the action refuses and says so rather
 * than silently truncating.
 */
export const MAX_SCHEDULED_DAYS = 1100

/** The three job fields that decide the generated schedule. */
export type ScheduleKey = {
  crew_id: string | null
  start_date: string | null
  end_date: string | null
}

export function scheduleChanged(prev: ScheduleKey, next: ScheduleKey) {
  return (
    (prev.crew_id ?? null) !== (next.crew_id ?? null) ||
    (prev.start_date ?? null) !== (next.start_date ?? null) ||
    (prev.end_date ?? null) !== (next.end_date ?? null)
  )
}

export type ScheduleJob = {
  id: string
  name: string
  address: string | null
  city: string | null
  crew_id: string
}

export type CrewEventInsert = {
  crew_id: string
  job_id: string
  title: string
  location: string | null
  starts_on: string
  ends_on: null
  created_by: string
}

/** The calendar line is the job name; the location is what the crew types into maps. */
export function crewEventRows(job: ScheduleJob, dates: string[], createdBy: string): CrewEventInsert[] {
  const location = [job.address, job.city].filter(Boolean).join(', ') || null
  return dates.map((date) => ({
    crew_id: job.crew_id,
    job_id: job.id,
    title: job.name,
    location,
    starts_on: date,
    ends_on: null,
    created_by: createdBy,
  }))
}
