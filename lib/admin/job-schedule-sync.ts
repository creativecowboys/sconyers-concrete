/**
 * Keeps a job's generated crew_events in step with its crew / start / finish.
 * Lives outside the 'use server' files so it is never exposed as an action of
 * its own; app/admin/jobs/actions.ts and the home calendar's scheduler
 * (app/admin/_actions/calendar.ts) both call it after saving a job.
 */

import {
  MAX_SCHEDULED_DAYS,
  crewEventRows,
  scheduleChanged,
  weekdayDates,
  type ScheduleKey,
} from '@/lib/admin/crew-schedule'
import { todayInGeorgia } from '@/lib/admin/format'
import type { createClient } from '@/lib/supabase/server'

type Supabase = Awaited<ReturnType<typeof createClient>>

/** The job fields the schedule is written from. */
export type SavedJob = {
  id: string
  name: string
  address: string | null
  city: string | null
  crew_id: string | null
  start_date: string | null
  end_date: string | null
}

/**
 * What the job detail page says about the schedule after a save. Carried in
 * the redirect so the server action stays stateless.
 *   scheduled=<n>       n weekday rows written for the crew
 *   schedule=failed     the job saved but the crew_events write did not
 *   schedule=too-long   the span is over MAX_SCHEDULED_DAYS, nothing written
 */
export type ScheduleOutcome = { scheduled: number } | { schedule: 'failed' | 'too-long' } | null

/**
 * Keeps this job's generated crew_events in step with crew / start / finish.
 *
 * Create: one row per weekday from start through finish, past days included —
 * a job entered a week late still gets its history.
 * Edit: only when crew, start or finish changed. Delete THIS job's rows dated
 * today or later, then regenerate from max(start, today) through finish. Past
 * rows are never touched: they are the days-on-site history the home widget
 * is built on. Clearing the crew is the same path with nothing to regenerate.
 *
 * Only rows with job_id = this job are ever deleted. That does include an
 * entry the office typed on the Crews page and tied to this job, if it is
 * dated today or later — flagged in the PR for Dave.
 */
export async function syncCrewSchedule(
  supabase: Supabase,
  job: SavedJob,
  createdBy: string,
  previous: ScheduleKey | null
): Promise<ScheduleOutcome> {
  const today = todayInGeorgia()

  if (previous) {
    if (!scheduleChanged(previous, job)) return null
    const { error } = await supabase
      .from('crew_events')
      .delete()
      .eq('job_id', job.id)
      .gte('starts_on', today)
    if (error) {
      console.error('[admin/jobs] schedule clear failed:', error.message)
      return { schedule: 'failed' }
    }
  }

  if (!job.crew_id || !job.start_date || !job.end_date) return null

  const dates = weekdayDates(job.start_date, job.end_date, previous ? today : undefined)
  if (dates.length === 0) return { scheduled: 0 }
  if (dates.length > MAX_SCHEDULED_DAYS) return { schedule: 'too-long' }

  const rows = crewEventRows({ ...job, crew_id: job.crew_id }, dates, createdBy)
  const { error } = await supabase.from('crew_events').insert(rows)
  if (error) {
    console.error('[admin/jobs] schedule write failed:', error.message)
    return { schedule: 'failed' }
  }
  return { scheduled: rows.length }
}
