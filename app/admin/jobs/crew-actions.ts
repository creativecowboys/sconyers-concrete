'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { MAX_SCHEDULED_DAYS } from '@/lib/admin/crew-schedule'
import {
  bookedDays,
  daysToAdd,
  planCrewDays,
  planCrewRange,
  readStretches,
  stretchDays,
  type CrewRow,
  type Stretch,
} from '@/lib/admin/crew-range'
import { skipBreaks, type DateSpan } from '@/lib/admin/job-ranges'
import { loadSpans } from '@/lib/admin/job-ranges-server'
import { readAll } from '@/lib/admin/read-all'
import { createClient } from '@/lib/supabase/server'

/**
 * Crews on one job, from the job page's "Crew days on this job" section
 * (Dave, Dec 17: "we need the default to be the length of the job, even if it
 * was in the past. Then the option to change the date. or add a second crew
 * if needed with their own dates").
 *
 *   addCrewToJob     books a crew on the job for its dates (the form starts
 *                    on the job's own dates, past days included); days it
 *                    already has are not booked twice
 *   setCrewJobDates  sets one crew's dates on the job: days outside them come
 *                    off, missing days inside them go on, past days included
 *
 * Both take up to three stretches with breaks between (Dave, Dec 18:
 * Gabriel's crew on the fire station one day on the 21st, then back on the
 * 28th for 4 days). One stretch works as before: the job's own break days are
 * skipped. With two or three, the crew gets exactly those days.
 *
 * One crew_events row per day, weekends included, like every other booking.
 * Office only. Results come back to the job page in the query string.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function text(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Back to where the form was: the job page, or the job board's quick
 * "Add a crew" on a job card (Dave, Dec 17: "on the job board, can we add a
 * quick option to add a crew there").
 */
function back(jobId: string, query: Record<string, string>, board = false): never {
  if (board) redirect(`/admin/jobs?${new URLSearchParams({ ...query, job: jobId })}#job-${jobId}`)
  redirect(`/admin/jobs/${jobId}?${new URLSearchParams(query)}#crew-days`)
}

function refresh(jobId: string) {
  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath(`/admin/jobs/${jobId}`)
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
}

type Ctx = {
  jobId: string
  crewId: string
  from: string
  to: string
  /** the crew's stretches from the form, first one always there */
  stretches: Stretch[]
  job: { name: string; address: string | null; city: string | null }
  crewName: string
  /** the job's stretches of work; booking skips the breaks between them */
  spans: DateSpan[]
}

/** Checks the form and loads the job and crew. Redirects back on any problem. */
async function read(
  formData: FormData,
  supabase: Awaited<ReturnType<typeof createClient>>,
  board = false
): Promise<Ctx> {
  const jobId = text(formData, 'job_id')
  if (!UUID.test(jobId)) redirect('/admin/jobs')
  const crewId = text(formData, 'crew_id')
  if (!UUID.test(crewId)) back(jobId, { crew_error: 'crew' }, board)
  const read = readStretches((key) => text(formData, key))
  if ('error' in read) back(jobId, { crew_error: read.error }, board)
  const stretches = read.stretches
  const from = stretches.reduce((m, s) => (s.from < m ? s.from : m), stretches[0].from)
  const to = stretches.reduce((m, s) => (s.to > m ? s.to : m), stretches[0].to)

  const [{ data: job }, { data: crew }] = await Promise.all([
    supabase
      .from('jobs')
      .select('name, address, city, start_date, end_date')
      .eq('id', jobId)
      .maybeSingle<{
        name: string
        address: string | null
        city: string | null
        start_date: string | null
        end_date: string | null
      }>(),
    supabase.from('crews').select('name').eq('id', crewId).maybeSingle<{ name: string }>(),
  ])
  if (!job) redirect('/admin/jobs')
  if (!crew) back(jobId, { crew_error: 'crew' }, board)
  const spans = await loadSpans(supabase, { id: jobId, start_date: job.start_date, end_date: job.end_date })
  return { jobId, crewId, from, to, stretches, job, crewName: crew.name, spans }
}

async function crewRows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  jobId: string,
  crewId: string,
  board = false
) {
  const { data, error } = await readAll<CrewRow>((from, to) =>
    supabase
      .from('crew_events')
      .select('id, starts_on, ends_on')
      .eq('job_id', jobId)
      .eq('crew_id', crewId)
      .order('starts_on')
      .order('id')
      .range(from, to)
  )
  if (error) {
    console.error('[admin/jobs] crew read failed:', error.message)
    back(jobId, { crew_error: 'save' }, board)
  }
  return (data ?? []) as CrewRow[]
}

async function insertDays(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ctx: Ctx,
  dates: string[],
  createdBy: string
) {
  if (dates.length === 0) return true
  const location = [ctx.job.address, ctx.job.city].filter(Boolean).join(', ') || null
  const { error } = await supabase.from('crew_events').insert(
    dates.map((date) => ({
      crew_id: ctx.crewId,
      job_id: ctx.jobId,
      title: ctx.job.name,
      location,
      starts_on: date,
      ends_on: null,
      created_by: createdBy,
    }))
  )
  if (error) console.error('[admin/jobs] crew booking failed:', error.message)
  return !error
}

export async function addCrewToJob(formData: FormData) {
  const profile = await requireOffice()
  const supabase = await createClient()
  const board = text(formData, 'from') === 'board'
  const ctx = await read(formData, supabase, board)

  const rows = await crewRows(supabase, ctx.jobId, ctx.crewId, board)
  // One stretch: break days between the job's stretches of work are skipped
  // (Dec 17). Two or three: exactly the days given (Dec 18).
  const have = bookedDays(rows)
  const dates =
    ctx.stretches.length === 1
      ? skipBreaks(daysToAdd(rows, ctx.from, ctx.to), ctx.spans)
      : stretchDays(ctx.stretches).filter((d) => !have.has(d))
  if (dates.length > MAX_SCHEDULED_DAYS) back(ctx.jobId, { crew_error: 'too-long' }, board)
  if (!(await insertDays(supabase, ctx, dates, profile.id))) back(ctx.jobId, { crew_error: 'save' }, board)

  refresh(ctx.jobId)
  back(ctx.jobId, { crew_saved: ctx.crewName, added: String(dates.length) }, board)
}

export async function setCrewJobDates(formData: FormData) {
  const profile = await requireOffice()
  const supabase = await createClient()
  const ctx = await read(formData, supabase)

  const rows = await crewRows(supabase, ctx.jobId, ctx.crewId)
  const plan =
    ctx.stretches.length === 1
      ? (() => {
          const planned = planCrewRange(rows, ctx.from, ctx.to)
          return { ...planned, addDates: skipBreaks(planned.addDates, ctx.spans) }
        })()
      : planCrewDays(rows, stretchDays(ctx.stretches))
  if (plan.addDates.length > MAX_SCHEDULED_DAYS) back(ctx.jobId, { crew_error: 'too-long' })

  // Add first, then take off: if the delete fails the crew still has its days.
  if (!(await insertDays(supabase, ctx, plan.addDates, profile.id))) back(ctx.jobId, { crew_error: 'save' })
  for (let i = 0; i < plan.deleteIds.length; i += 200) {
    const { error } = await supabase.from('crew_events').delete().in('id', plan.deleteIds.slice(i, i + 200))
    if (error) {
      console.error('[admin/jobs] crew date trim failed:', error.message)
      refresh(ctx.jobId)
      back(ctx.jobId, { crew_error: 'trim' })
    }
  }

  refresh(ctx.jobId)
  back(ctx.jobId, { crew_saved: ctx.crewName, dates_set: `${ctx.from}_${ctx.to}` })
}
