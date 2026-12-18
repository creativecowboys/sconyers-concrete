/**
 * Keeps a job's generated crew_events in step with its crew / start / finish.
 * Lives outside the 'use server' files so it is never exposed as an action of
 * its own; app/admin/jobs/actions.ts and the home calendar's scheduler
 * (app/admin/_actions/calendar.ts) both call it after saving a job.
 */

import { MAX_SCHEDULED_DAYS, crewEventRows, scheduleChanged, type ScheduleKey } from '@/lib/admin/crew-schedule'
import { bookedDays, everyDay, planCrewDays, type CrewRow } from '@/lib/admin/crew-range'
import { followJobDates } from '@/lib/admin/follow-dates'
import { readAll } from '@/lib/admin/read-all'
import { planCrewSync } from '@/lib/admin/schedule-plan'
import { todayInGeorgia } from '@/lib/admin/format'
import { jobSpans, mainSpan, skipBreaks, type DateSpan } from '@/lib/admin/job-ranges'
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
 *   moved=<n>           the job's dates changed and n crews moved with it (Dec 18)
 */
export type ScheduleOutcome =
  | { scheduled: number }
  | { moved: number }
  | { schedule: 'failed' | 'too-long' }
  | null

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
  // Dec 18: the job's dates moved. Every crew on the job moves with it (see
  // lib/admin/follow-dates.ts), not just the Crew-line crew. A Crew-line swap
  // in the same save still goes through the older path below for those two.
  const oldSpan = previous ? mainSpan(previous) : null
  const newSpan = mainSpan(job)
  const crewChanged = previous !== null && (previous.crew_id ?? null) !== (job.crew_id ?? null)
  if (oldSpan && newSpan) {
    const datesChanged = oldSpan.start !== newSpan.start || oldSpan.end !== newSpan.end
    if (!datesChanged && !crewChanged) return null
    if (datesChanged) {
      const skip = crewChanged ? [previous?.crew_id ?? null, job.crew_id ?? null] : []
      const moved = await moveCrewsWithJob(supabase, job, oldSpan, newSpan, createdBy, skip)
      if (!crewChanged) return moved
      if (moved && 'schedule' in moved) return moved
    }
  }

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
    const crewLine = job.crew_id
    const { data, error } = await readAll<{ starts_on: string; ends_on: string | null }>((from, to) =>
      supabase
        .from('crew_events')
        .select('starts_on, ends_on')
        .eq('job_id', job.id)
        .eq('crew_id', crewLine)
        .order('starts_on')
        .order('id')
        .range(from, to)
    )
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

/**
 * Every crew on the job follows the job's new dates (Dec 18). One read of the
 * job's crew days, then per crew: add the missing days first, then take off
 * the rest, so a failed delete never leaves a crew with fewer days.
 */
export async function moveCrewsWithJob(
  supabase: Supabase,
  job: SavedJob,
  oldSpan: DateSpan,
  newSpan: DateSpan,
  createdBy: string,
  skip: (string | null)[],
  /** for one of the job's later stretches: the days of every other stretch */
  otherStretchDays?: Set<string>
): Promise<ScheduleOutcome> {
  const { data, error } = await readAll<CrewRow & { crew_id: string }>((from, to) =>
    supabase
      .from('crew_events')
      .select('id, crew_id, starts_on, ends_on')
      .eq('job_id', job.id)
      .order('starts_on')
      .order('id')
      .range(from, to)
  )
  if (error) {
    console.error('[admin/jobs] crew read for date move failed:', error.message)
    return { schedule: 'failed' }
  }

  const { byJob } = await readRanges(supabase, [job.id])
  const extras = byJob.get(job.id) ?? []
  const inMain = (d: string) => (d >= oldSpan.start && d <= oldSpan.end) || (d >= newSpan.start && d <= newSpan.end)
  const keep = new Set<string>()
  if (otherStretchDays) {
    for (const d of otherStretchDays) if (!inMain(d)) keep.add(d)
  } else {
    for (const r of extras) {
      for (const d of bookedDays([{ starts_on: r.starts_on, ends_on: r.ends_on }])) if (!inMain(d)) keep.add(d)
    }
  }

  const byCrew = new Map<string, CrewRow[]>()
  for (const row of (data ?? []) as (CrewRow & { crew_id: string })[]) {
    if (skip.includes(row.crew_id)) continue
    const list = byCrew.get(row.crew_id) ?? []
    list.push({ id: row.id, starts_on: row.starts_on, ends_on: row.ends_on })
    byCrew.set(row.crew_id, list)
  }

  let moved = 0
  const spans = jobSpans({ start_date: newSpan.start, end_date: newSpan.end }, extras)
  // The Crew-line crew with nothing booked yet gets the whole new dates.
  if (!otherStretchDays && job.crew_id && !skip.includes(job.crew_id) && !byCrew.has(job.crew_id)) {
    const dates = skipBreaks(everyDay(newSpan.start, newSpan.end), spans)
    if (dates.length > MAX_SCHEDULED_DAYS) return { schedule: 'too-long' }
    if (dates.length) {
      const { error: insertError } = await supabase.from('crew_events').insert(crewEventRows({ ...job, crew_id: job.crew_id }, dates, createdBy))
      if (insertError) {
        console.error('[admin/jobs] crew-line booking failed:', insertError.message)
        return { schedule: 'failed' }
      }
      moved += 1
    }
  }

  for (const [crewId, rows] of byCrew) {
    const have = [...bookedDays(rows)].sort()
    const want = followJobDates(have, oldSpan, newSpan, keep)
    if (want.length === have.length && want.every((d, i) => d === have[i])) continue
    if (want.length > MAX_SCHEDULED_DAYS) return { schedule: 'too-long' }
    const plan = planCrewDays(rows, want)
    for (let i = 0; i < plan.addDates.length; i += 500) {
      const { error: insertError } = await supabase
        .from('crew_events')
        .insert(crewEventRows({ ...job, crew_id: crewId }, plan.addDates.slice(i, i + 500), createdBy))
      if (insertError) {
        console.error('[admin/jobs] crew move booking failed:', insertError.message)
        return { schedule: 'failed' }
      }
    }
    moved += 1
    for (let i = 0; i < plan.deleteIds.length; i += 200) {
      const { error: deleteError } = await supabase.from('crew_events').delete().in('id', plan.deleteIds.slice(i, i + 200))
      if (deleteError) {
        console.error('[admin/jobs] crew move trim failed:', deleteError.message)
        return { schedule: 'failed' }
      }
    }
  }
  return { moved }
}
