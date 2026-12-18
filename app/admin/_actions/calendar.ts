'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { MAX_SCHEDULED_DAYS, type ScheduleKey } from '@/lib/admin/crew-schedule'
import { todayInGeorgia } from '@/lib/admin/format'
import { syncCrewSchedule } from '@/lib/admin/job-schedule-sync'
import { daysToAdd, everyDay } from '@/lib/admin/crew-range'
import { readAll } from '@/lib/admin/read-all'
import { skipBreaks } from '@/lib/admin/job-ranges'
import { loadSpans } from '@/lib/admin/job-ranges-server'
import { spanDates } from '@/lib/admin/span'
import type { JobStatus } from '@/lib/admin/types'
import { isIsoDate } from '@/lib/admin/week'
import { rainToAdd, type RainRow } from '@/lib/admin/rain'
import { createClient } from '@/lib/supabase/server'

/**
 * The home calendar's click-a-day scheduler (Dave, Dec 15: "he can click on
 * the date, like, let's say the 28th... he can assign a job or a team there
 * and pick the span of how long"). Two things it can do from one dialog:
 *
 *   mode=crew  book a crew on a job from the clicked day for N days — one
 *              crew_events row per day, weekends included (Dave, Dec 17), the
 *              same unit the job screen writes and the home widget counts as
 *              a day on site. A job is required: "the crews should not be
 *              able to be on the caledar, without being attached to a job".
 *   mode=rain  mark those days as rain days, for every job or one job, or
 *              take the rain off them (Dave, Dec 17: "on a rainy day, they
 *              can't work. that rain day can show"). Crew bookings and job
 *              dates are left as they are.
 *   mode=job   set an existing job's start and finish (optionally its crew),
 *              or start a new job on those dates. Same schedule sync as
 *              saving the job form.
 *
 * Office only, like every schedule write. Errors and results come back to the
 * home page in the query string so the action stays stateless.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function text(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function back(query: Record<string, string>): never {
  redirect(`/admin?${new URLSearchParams(query)}#calendar`)
}

/** The rain_days table is not there yet (its SQL has not been run). */
function noTable(code: string | undefined) {
  return code === '42P01' || code === 'PGRST205'
}

function refresh() {
  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
}

export async function scheduleFromCalendar(formData: FormData) {
  const profile = await requireOffice()

  const mode = text(formData, 'mode')
  const start = text(formData, 'start')
  const end = text(formData, 'end')

  if (!isIsoDate(start) || !isIsoDate(end) || end < start) back({ sched_error: 'dates' })

  const supabase = await createClient()

  if (mode === 'crew') {
    const crewId = text(formData, 'crew_id')
    const jobId = text(formData, 'job_id')
    if (!UUID.test(crewId)) back({ sched_error: 'crew' })
    if (!UUID.test(jobId)) back({ sched_error: 'job' })

    const { data: job } = await supabase
      .from('jobs')
      .select('name, address, city, start_date, end_date')
      .eq('id', jobId)
      .maybeSingle<{
        name: string
        address: string | null
        city: string | null
        start_date: string | null
        end_date: string | null
      }>()
    if (!job) back({ sched_error: 'job' })
    const title = job.name
    const location = [job.address, job.city].filter(Boolean).join(', ') || null

    if (spanDates(start, end).length === 0) back({ sched_error: 'dates' })
    // Days this crew already has on this job are not booked twice.
    const { data: existing, error: readError } = await supabase
      .from('crew_events')
      .select('starts_on, ends_on')
      .eq('job_id', jobId)
      .eq('crew_id', crewId)
      .limit(2000)
    if (readError) {
      console.error('[admin/calendar] crew read failed:', readError.message)
      back({ sched_error: 'save' })
    }
    // Break days between the job's stretches of work are skipped (Dec 17).
    const spans = await loadSpans(supabase, { id: jobId, start_date: job.start_date, end_date: job.end_date })
    const dates = skipBreaks(
      daysToAdd((existing ?? []) as { starts_on: string; ends_on: string | null }[], start, end),
      spans
    )
    if (dates.length > MAX_SCHEDULED_DAYS) back({ sched_error: 'too-long' })
    if (dates.length === 0) {
      refresh()
      back({ booked: '0', from: start })
    }

    const { error } = await supabase.from('crew_events').insert(
      dates.map((date) => ({
        crew_id: crewId,
        job_id: jobId,
        title,
        location,
        starts_on: date,
        ends_on: null,
        created_by: profile.id,
      }))
    )
    if (error) {
      console.error('[admin/calendar] crew booking failed:', error.message)
      back({ sched_error: 'save' })
    }
    refresh()
    back({ booked: String(dates.length), from: start })
  }

  if (mode === 'rain') {
    const target = text(formData, 'rain_job')
    const jobId = target === 'all' ? null : target
    if (jobId !== null && !UUID.test(jobId)) back({ sched_error: 'job' })
    const dates = spanDates(start, end)
    if (dates.length === 0) back({ sched_error: 'dates' })
    if (dates.length > MAX_SCHEDULED_DAYS) back({ sched_error: 'too-long' })

    if (text(formData, 'rain_action') === 'clear') {
      let request = supabase.from('rain_days').delete().gte('day', start).lte('day', end)
      // "Every job" clears all rain on those days; one job clears only its own.
      if (jobId) request = request.eq('job_id', jobId)
      const { data, error } = await request.select('id')
      if (error) {
        console.error('[admin/calendar] rain clear failed:', error.message)
        back({ sched_error: noTable(error.code) ? 'rain-db' : 'save' })
      }
      refresh()
      back({ rain_cleared: String(data?.length ?? 0), from: start })
    }

    let read = supabase.from('rain_days').select('day, job_id').gte('day', start).lte('day', end).limit(2000)
    read = jobId ? read.eq('job_id', jobId) : read.is('job_id', null)
    const { data: existing, error: readError } = await read
    if (readError) {
      console.error('[admin/calendar] rain read failed:', readError.message)
      back({ sched_error: noTable(readError.code) ? 'rain-db' : 'save' })
    }
    const add = rainToAdd((existing ?? []) as RainRow[], jobId, dates)
    if (add.length) {
      const { error } = await supabase
        .from('rain_days')
        .insert(add.map((day) => ({ day, job_id: jobId, created_by: profile.id })))
      if (error) {
        console.error('[admin/calendar] rain save failed:', error.message)
        back({ sched_error: noTable(error.code) ? 'rain-db' : 'save' })
      }
    }
    refresh()
    back({ rain: String(add.length), from: start })
  }

  if (mode === 'job') {
    const jobId = text(formData, 'job_id')
    const crewId = text(formData, 'crew_id')
    if (crewId && !UUID.test(crewId)) back({ sched_error: 'crew' })

    const today = todayInGeorgia()
    // Scheduling a job that is still being bid moves it onto the board, or it
    // would never show on the calendar (which shows active and upcoming jobs).
    const liveStatus: JobStatus = start <= today ? 'active' : 'upcoming'

    if (jobId === 'new') {
      const name = text(formData, 'new_name').slice(0, 200)
      if (!name) back({ sched_error: 'name' })
      const values = {
        name,
        status: liveStatus,
        start_date: start,
        end_date: end,
        crew_id: crewId || null,
        job_type: 'day_rate' as const,
        crew_share_pct: 80,
        created_by: profile.id,
      }
      const { data, error } = await supabase.from('jobs').insert(values).select('id').single()
      if (error || !data) {
        console.error('[admin/calendar] new job failed:', error?.message)
        back({ sched_error: 'save' })
      }
      const outcome = await syncCrewSchedule(
        supabase,
        { id: data.id, name, address: null, city: null, crew_id: values.crew_id, start_date: start, end_date: end },
        profile.id,
        null
      )
      refresh()
      if (outcome && 'schedule' in outcome) back({ sched_error: outcome.schedule === 'too-long' ? 'too-long' : 'crew-move', from: start })
      back({ job_saved: data.id, from: start })
    }

    if (!UUID.test(jobId)) back({ sched_error: 'job' })
    const { data: previous } = await supabase
      .from('jobs')
      .select('name, address, city, status, crew_id, start_date, end_date')
      .eq('id', jobId)
      .maybeSingle<ScheduleKey & { name: string; address: string | null; city: string | null; status: JobStatus }>()
    if (!previous) back({ sched_error: 'job' })

    // Dec 18 (Josh: "it still replaces to whatever the current date is you set
    // on job and replaces previous date"): a job that already has dates gets
    // these days ADDED as one more stretch, unless "Move the job" was picked.
    if (text(formData, 'job_action') !== 'move' && (previous.start_date || previous.end_date)) {
      const spans = await loadSpans(supabase, { id: jobId, start_date: previous.start_date, end_date: previous.end_date })
      const covered = new Set(spans.flatMap((s) => everyDay(s.start, s.end)))
      const newDays = everyDay(start, end)
      if (newDays.length > MAX_SCHEDULED_DAYS) back({ sched_error: 'too-long' })
      if (newDays.some((d) => !covered.has(d))) {
        const { error: rangeError } = await supabase
          .from('job_date_ranges')
          .insert({ job_id: jobId, starts_on: start, ends_on: end, created_by: profile.id })
        if (rangeError) {
          console.error('[admin/calendar] add job dates failed:', rangeError.message)
          back({ sched_error: noTable(rangeError.code) ? 'ranges-db' : 'save' })
        }
      }
      if (previous.status === 'bidding') await supabase.from('jobs').update({ status: liveStatus }).eq('id', jobId)

      // The crew picked, or else every crew already on the job, gets the days.
      const { data: rows, error: readError } = await readAll<{ crew_id: string; starts_on: string; ends_on: string | null }>(
        (from, to) =>
          supabase
            .from('crew_events')
            .select('crew_id, starts_on, ends_on')
            .eq('job_id', jobId)
            .order('starts_on')
            .order('id')
            .range(from, to)
      )
      if (readError) {
        console.error('[admin/calendar] crew read failed:', readError.message)
        back({ sched_error: 'crew-move' })
      }
      const byCrew = new Map<string, { starts_on: string; ends_on: string | null }[]>()
      for (const id of crewId ? [crewId] : previous.crew_id ? [previous.crew_id] : []) byCrew.set(id, [])
      for (const row of rows) {
        if (crewId && row.crew_id !== crewId) continue
        const list = byCrew.get(row.crew_id) ?? []
        list.push(row)
        byCrew.set(row.crew_id, list)
      }
      const location = [previous.address, previous.city].filter(Boolean).join(', ') || null
      const insert = [...byCrew].flatMap(([id, list]) =>
        daysToAdd(list, start, end).map((day) => ({
          crew_id: id,
          job_id: jobId,
          title: previous.name,
          location,
          starts_on: day,
          ends_on: null,
          created_by: profile.id,
        }))
      )
      for (let i = 0; i < insert.length; i += 500) {
        const { error: bookError } = await supabase.from('crew_events').insert(insert.slice(i, i + 500))
        if (bookError) {
          console.error('[admin/calendar] crew booking for added days failed:', bookError.message)
          refresh()
          back({ sched_error: 'crew-move', from: start })
        }
      }
      refresh()
      revalidatePath(`/admin/jobs/${jobId}`)
      back({ job_added: jobId, crew_days: String(insert.length), from: start })
    }

    const next = {
      start_date: start,
      end_date: end,
      // No crew picked = keep the one the job already has.
      crew_id: crewId || previous.crew_id,
      status: previous.status === 'bidding' ? liveStatus : previous.status,
    }
    const { error } = await supabase.from('jobs').update(next).eq('id', jobId)
    if (error) {
      console.error('[admin/calendar] job dates failed:', error.message)
      back({ sched_error: 'save' })
    }
    const moved = await syncCrewSchedule(
      supabase,
      { id: jobId, name: previous.name, address: previous.address, city: previous.city, ...next },
      profile.id,
      { crew_id: previous.crew_id, start_date: previous.start_date, end_date: previous.end_date }
    )
    refresh()
    revalidatePath(`/admin/jobs/${jobId}`)
    // Dec 18: a crew move that failed used to go by without a word.
    if (moved && 'schedule' in moved) back({ sched_error: moved.schedule === 'too-long' ? 'too-long' : 'crew-move', from: start })
    back({ job_saved: jobId, from: start })
  }

  back({ sched_error: 'save' })
}
