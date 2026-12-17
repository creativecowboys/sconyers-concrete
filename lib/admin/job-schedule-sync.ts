/**
 * Keeps a job's generated crew_events in step with its crew / start / finish.
 * Lives outside the 'use server' files so it is never exposed as an action of
 * its own; app/admin/jobs/actions.ts and the home calendar's scheduler
 * (app/admin/_actions/calendar.ts) both call it after saving a job.
 */

import { MAX_SCHEDULED_DAYS, crewEventRows, scheduleChanged, type ScheduleKey } from '@/lib/admin/crew-schedule'
import { bookedDays } from '@/lib/admin/crew-range'
import { planCrewSync } from '@/lib/admin/schedule-plan'
import { todayInGeorgia } from '@/lib/admin/format'
import { mainSpan } from '@/lib/admin/job-ranges'
import { readRanges } from '@/lib/admin/job-ranges-server'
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
 *   scheduled=<n>       n day rows written for the crew
 *   schedule=failed     the job saved but the crew_events write did not
 *   schedule=too-long   the span is over MAX_SCHEDULED_DAYS, nothing written
 */
export type ScheduleOutcome = { scheduled: number } | { schedule: 'failed' | 'too-long' } | null

/**
 * Keeps this job's own crew (the Crew line) in step with crew / start / finish.
 * The plan is worked out in lib/admin/schedule-plan.ts (tested there).
 *
 * Create, or a crew put on a job that had none: one row per day (weekends
 * included) from start through finish, past days included (Dave, Dec 17: "the
 * default to be the length of the job, even if it was in the past").
 * Edit: only when crew, start or finish changed. Delete the PREVIOUS Crew-line
 * crew's rows on this job dated today or later, then write the crew's days:
 * same crew from today on plus any past days before the old start, a swapped
 * crew from today on. Past rows are never deleted: they are the days-on-site
 * history the home widget is built on.
 *
 * Any other crew booked on this job (from the calendar or the Crews page) is
 * left exactly as it is — Dec 17 fix: those used to be wiped on every date
 * change. The home calendar shows them as days over / under the job instead.
 */
export async function syncCrewSchedule(
  supabase: Supabase,
  job: SavedJob,
  createdBy: string,
  previous: ScheduleKey | null
): Promise<ScheduleOutcome> {
  const today = todayInGeorgia()

  // Days in the job's extra stretches of work (job_date_ranges, Dec 17) that
  // the job's own dates don't cover. Changing the job's own dates leaves the
  // crew's days in those stretches alone; a swapped crew gets them too.
  const main = mainSpan(job)
  const { byJob } = await readRanges(supabase, [job.id])
  const extraDays = new Set<string>()
  for (const r of byJob.get(job.id) ?? []) {
    const end = r.ends_on && r.ends_on >= r.starts_on ? r.ends_on : r.starts_on
    for (const d of bookedDays([{ starts_on: r.starts_on, ends_on: end }])) {
      if (d >= today && !(main && d >= main.start && d <= main.end)) extraDays.add(d)
    }
  }
  const sameCrewKept = (crewId: string | null) =>
    crewId !== null && crewId === (job.crew_id ?? null) && extraDays.size > 0

  // Days the crew already has on this job that the clear below leaves in
  // place, so they are not written twice. Read only when something changed.
  let alreadyBooked: string[] = []
  const key = { crew_id: job.crew_id, start_date: job.start_date, end_date: job.end_date }
  if (job.crew_id && (!previous || scheduleChanged(previous, key))) {
    const { data, error } = await supabase
      .from('crew_events')
      .select('starts_on, ends_on')
      .eq('job_id', job.id)
      .eq('crew_id', job.crew_id)
      .limit(2000)
    if (error) {
      console.error('[admin/jobs] schedule read failed:', error.message)
      return { schedule: 'failed' }
    }
    const sameCrew = job.crew_id === (previous?.crew_id ?? null)
    const staying = ((data ?? []) as { starts_on: string; ends_on: string | null }[]).filter(
      (row) => !(sameCrew && row.starts_on >= today) || (sameCrew && !row.ends_on && extraDays.has(row.starts_on))
    )
    alreadyBooked = [...bookedDays(staying)]
  }

  const plan = planCrewSync(previous, job, today, alreadyBooked)
  if (!plan) return null

  if (plan.clearCrewId) {
    let clear = supabase
      .from('crew_events')
      .delete()
      .eq('job_id', job.id)
      .eq('crew_id', plan.clearCrewId)
      .gte('starts_on', today)
    // Same crew, new dates: its single days in the extra stretches stay.
    if (sameCrewKept(plan.clearCrewId)) {
      clear = clear.or(`ends_on.not.is.null,starts_on.not.in.(${[...extraDays].join(',')})`)
    }
    const { error } = await clear
    if (error) {
      console.error('[admin/jobs] schedule clear failed:', error.message)
      return { schedule: 'failed' }
    }
  }

  if (!plan.crewId || !job.start_date) return null
  // A crew swapped onto the job also gets the extra stretches, today on.
  const booked = new Set([...alreadyBooked, ...plan.dates])
  const extra =
    plan.clearCrewId && plan.clearCrewId !== plan.crewId ? [...extraDays].filter((d) => !booked.has(d)) : []
  const dates = [...plan.dates, ...extra].sort()
  if (dates.length === 0) return alreadyBooked.length > 0 ? null : { scheduled: 0 }
  if (dates.length > MAX_SCHEDULED_DAYS) return { schedule: 'too-long' }

  const rows = crewEventRows({ ...job, crew_id: plan.crewId }, dates, createdBy)
  const { error } = await supabase.from('crew_events').insert(rows)
  if (error) {
    console.error('[admin/jobs] schedule write failed:', error.message)
    return { schedule: 'failed' }
  }
  return { scheduled: rows.length }
}
