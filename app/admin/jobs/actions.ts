'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { MAX_SCHEDULED_DAYS, type ScheduleKey } from '@/lib/admin/crew-schedule'
import { daysToAdd, everyDay, planClearFrom, type CrewRow } from '@/lib/admin/crew-range'
import { jobSpans } from '@/lib/admin/job-ranges'
import { noTable, readRanges } from '@/lib/admin/job-ranges-server'
import { todayInGeorgia } from '@/lib/admin/format'
import { writeScope } from '@/lib/admin/job-scope'
import { addDaysToJob } from '@/lib/admin/job-days'
import { moveCrewsWithJob, syncCrewSchedule, type ScheduleOutcome } from '@/lib/admin/job-schedule-sync'
import { dollarsToCents, parsePercent } from '@/lib/admin/money'
import { JOB_STATUSES, JOB_TYPES, type JobStatus, type JobType } from '@/lib/admin/types'
import { isIsoDate } from '@/lib/admin/week'
import { readAll } from '@/lib/admin/read-all'
import { createClient } from '@/lib/supabase/server'

function text(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function nullable(formData: FormData, key: string) {
  return text(formData, key) || null
}

function status(formData: FormData): JobStatus {
  const value = text(formData, 'status')
  return (JOB_STATUSES as readonly string[]).includes(value)
    ? (value as JobStatus)
    : 'active'
}

function jobType(formData: FormData): JobType {
  const value = text(formData, 'job_type')
  return (JOB_TYPES as readonly string[]).includes(value) ? (value as JobType) : 'day_rate'
}

/** A whole non-negative number, or null. "12.5 days" is not a bid. */
function wholeNumber(formData: FormData, key: string) {
  const value = text(formData, key)
  return /^\d+$/.test(value) ? Number(value) : null
}

function payload(formData: FormData) {
  // Only the chosen type's numbers are kept; the other type's columns go back
  // to null so a job switched from 80/20 to day rate does not carry a ghost
  // contract into the home widget.
  const type = jobType(formData)
  const dayRate = type === 'day_rate'
  return {
    name: text(formData, 'name'),
    client_name: nullable(formData, 'client_name'),
    address: nullable(formData, 'address'),
    city: nullable(formData, 'city'),
    county: nullable(formData, 'county'),
    status: status(formData),
    start_date: nullable(formData, 'start_date'),
    end_date: nullable(formData, 'end_date'),
    crew_id: nullable(formData, 'crew_id'),
    notes: nullable(formData, 'notes'),
    job_type: type,
    day_rate_cents: dayRate ? dollarsToCents(text(formData, 'day_rate')) : null,
    days_bid: dayRate ? wholeNumber(formData, 'days_bid') : null,
    contract_cents: dayRate ? null : dollarsToCents(text(formData, 'contract')),
    crew_share_pct: dayRate ? 80 : (parsePercent(text(formData, 'crew_share_pct')) ?? 80),
  }
}

function detailUrl(id: string, outcome: ScheduleOutcome, scopeFailed = false) {
  const query = new URLSearchParams(
    !outcome
      ? {}
      : 'scheduled' in outcome
        ? { scheduled: String(outcome.scheduled) }
        : 'moved' in outcome
          ? { moved: String(outcome.moved) }
          : { schedule: outcome.schedule }
  )
  if (scopeFailed) query.set('scope_error', 'save')
  const q = query.toString()
  return q ? `/admin/jobs/${id}?${q}` : `/admin/jobs/${id}`
}

/**
 * Scope is saved on its own after the job, so a database that hasn't had the
 * scope column added yet still saves the rest of the job. True = it failed
 * with something typed in it.
 */
async function saveScope(supabase: Awaited<ReturnType<typeof createClient>>, id: string, formData: FormData) {
  if (!formData.has('scope')) return false
  const scope = nullable(formData, 'scope')
  const ok = await writeScope(supabase, id, scope)
  return !ok && scope !== null
}

export async function createJob(formData: FormData) {
  const profile = await requireOffice()
  const values = payload(formData)

  if (!values.name) redirect('/admin/jobs/new?error=name')

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('jobs')
    .insert({ ...values, created_by: profile.id })
    .select('id')
    .single()

  if (error) {
    console.error('[admin/jobs] create failed:', error.message)
    redirect('/admin/jobs/new?error=save')
  }

  const outcome = await syncCrewSchedule(supabase, { ...values, id: data.id }, profile.id, null)
  const scopeFailed = await saveScope(supabase, data.id, formData)

  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  redirect(detailUrl(data.id, outcome, scopeFailed))
}

export async function updateJob(formData: FormData) {
  const profile = await requireOffice()

  const id = text(formData, 'id')
  if (!id) redirect('/admin/jobs')

  const values = payload(formData)
  if (!values.name) redirect(`/admin/jobs/${id}/edit?error=name`)

  const supabase = await createClient()

  // What the schedule was built from before this save. Read first, so a
  // rename or a notes edit never touches the calendar.
  const { data: previous } = await supabase
    .from('jobs')
    .select('crew_id, start_date, end_date')
    .eq('id', id)
    .maybeSingle<ScheduleKey>()

  const { error } = await supabase.from('jobs').update(values).eq('id', id)

  if (error) {
    console.error('[admin/jobs] update failed:', error.message)
    redirect(`/admin/jobs/${id}/edit?error=save`)
  }

  const outcome = await syncCrewSchedule(
    supabase,
    { ...values, id },
    profile.id,
    previous ?? { crew_id: null, start_date: null, end_date: null }
  )
  const scopeFailed = await saveScope(supabase, id, formData)

  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath(`/admin/jobs/${id}`)
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  redirect(detailUrl(id, outcome, scopeFailed))
}

/**
 * The pencil next to DATES on the job page (Dave, Dec 17: "a quick way to
 * extend or shorten the date range of the crew"). Changes only start and
 * finish, then runs the same schedule sync as saving the full job form: the
 * job's own crew days from today on are rebuilt to match the new range, past
 * days before the old start are added, and days already worked are left as
 * history. Office only.
 */
export async function updateJobDates(formData: FormData) {
  const profile = await requireOffice()

  const id = text(formData, 'id')
  if (!id) redirect('/admin/jobs')

  const start = text(formData, 'start_date')
  const end = text(formData, 'end_date')
  if (!isIsoDate(start) || !isIsoDate(end)) redirect(`/admin/jobs/${id}?dates_error=missing`)
  if (end < start) redirect(`/admin/jobs/${id}?dates_error=order`)

  const supabase = await createClient()
  const { data: previous } = await supabase
    .from('jobs')
    .select('name, address, city, crew_id, start_date, end_date')
    .eq('id', id)
    .maybeSingle<ScheduleKey & { name: string; address: string | null; city: string | null }>()
  if (!previous) redirect('/admin/jobs')

  const { error } = await supabase.from('jobs').update({ start_date: start, end_date: end }).eq('id', id)
  if (error) {
    console.error('[admin/jobs] date update failed:', error.message)
    redirect(`/admin/jobs/${id}?dates_error=save`)
  }

  const outcome = await syncCrewSchedule(
    supabase,
    {
      id,
      name: previous.name,
      address: previous.address,
      city: previous.city,
      crew_id: previous.crew_id,
      start_date: start,
      end_date: end,
    },
    profile.id,
    { crew_id: previous.crew_id, start_date: previous.start_date, end_date: previous.end_date }
  )

  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath(`/admin/jobs/${id}`)
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  redirect(detailUrl(id, outcome))
}

/**
 * "Clear dates" under the date pencil (Dave, Dec 17: "remove the date, and
 * keep the job active on the job board, but not go on the home page
 * calendar"). The job keeps its status, so it stays on the job board. Every
 * crew's days on it from today on are removed so nothing of it is left on the
 * calendar; days already worked stay as the billing recap. The button asks
 * first. Office only.
 */
export async function clearJobDates(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  if (!id) redirect('/admin/jobs')

  const supabase = await createClient()
  const { data: rows, error: readError } = await supabase
    .from('crew_events')
    .select('id, starts_on, ends_on')
    .eq('job_id', id)
    .limit(5000)
  if (readError) {
    console.error('[admin/jobs] clear dates read failed:', readError.message)
    redirect(`/admin/jobs/${id}?dates_error=save`)
  }
  const plan = planClearFrom((rows ?? []) as CrewRow[], todayInGeorgia())

  const { error } = await supabase.from('jobs').update({ start_date: null, end_date: null }).eq('id', id)
  if (error) {
    console.error('[admin/jobs] clear dates failed:', error.message)
    redirect(`/admin/jobs/${id}?dates_error=save`)
  }
  // Extra stretches of work go too, or the job would stay on the calendar.
  // (No table yet = nothing to clear.)
  const { error: rangeError } = await supabase.from('job_date_ranges').delete().eq('job_id', id)
  if (rangeError && !noTable(rangeError.code)) console.error('[admin/jobs] clear ranges failed:', rangeError.message)

  let failed = false
  for (let i = 0; i < plan.deleteIds.length; i += 200) {
    const { error: delError } = await supabase.from('crew_events').delete().in('id', plan.deleteIds.slice(i, i + 200))
    if (delError) {
      console.error('[admin/jobs] clear dates bookings failed:', delError.message)
      failed = true
    }
  }
  for (const row of plan.trim) {
    const { error: trimError } = await supabase.from('crew_events').update({ ends_on: row.ends_on }).eq('id', row.id)
    if (trimError) {
      console.error('[admin/jobs] clear dates trim failed:', trimError.message)
      failed = true
    }
  }

  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath(`/admin/jobs/${id}`)
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  redirect(`/admin/jobs/${id}?dates_cleared=${failed ? 'partly' : 'yes'}`)
}

/**
 * The pencil next to Notes on the job page (Dave, Dec 17: "add a pencil icon
 * so we can start typing notes without hitting edit"). Changes only the
 * notes, so the crew calendar is never touched. Office only, like Edit.
 */
export async function updateJobNotes(formData: FormData) {
  await requireOffice()

  const id = text(formData, 'id')
  if (!id) redirect('/admin/jobs')

  const supabase = await createClient()
  const { error } = await supabase
    .from('jobs')
    .update({ notes: nullable(formData, 'notes') })
    .eq('id', id)
  if (error) {
    console.error('[admin/jobs] notes update failed:', error.message)
    redirect(`/admin/jobs/${id}?notes_error=save#notes`)
  }

  revalidatePath(`/admin/jobs/${id}`)
  redirect(`/admin/jobs/${id}#notes`)
}

/** The pencil next to Scope on the job page. Scope only; nothing else moves. */
export async function updateJobScope(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  if (!id) redirect('/admin/jobs')

  const supabase = await createClient()
  if (await saveScope(supabase, id, formData)) redirect(`/admin/jobs/${id}?scope_error=save#scope`)

  revalidatePath(`/admin/jobs/${id}`)
  redirect(`/admin/jobs/${id}#scope`)
}

/**
 * Delete a job (Dave, Dec 17). Its crew bookings go with it, because a crew
 * can't be on the calendar without a job, and its SOV lines go by cascade.
 * Photos, video and flagged changes stay: the database clears their link and
 * they keep the job's name, so nothing on file is lost.
 *
 * The bookings are read first and deleted only after the job delete works, so
 * a failed delete leaves everything as it was. The dialog sends confirm=yes.
 */
export async function deleteJob(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  if (!id) redirect('/admin/jobs')
  if (text(formData, 'confirm') !== 'yes') redirect(`/admin/jobs/${id}`)

  const supabase = await createClient()
  const { data: job } = await supabase.from('jobs').select('name').eq('id', id).maybeSingle<{ name: string }>()
  if (!job) redirect('/admin/jobs')

  const { data: bookingRows, error: readError } = await supabase
    .from('crew_events')
    .select('id')
    .eq('job_id', id)
    .limit(5000)
  if (readError) {
    console.error('[admin/jobs] delete: reading crew bookings failed:', readError.message)
    redirect(`/admin/jobs/${id}?delete_error=1`)
  }
  const bookingIds = ((bookingRows ?? []) as { id: string }[]).map((row) => row.id)

  const { error } = await supabase.from('jobs').delete().eq('id', id)
  if (error) {
    console.error('[admin/jobs] delete job failed:', error.message)
    redirect(`/admin/jobs/${id}?delete_error=1`)
  }

  let leftover = false
  for (let i = 0; i < bookingIds.length; i += 200) {
    const { error: bookingError } = await supabase.from('crew_events').delete().in('id', bookingIds.slice(i, i + 200))
    if (bookingError) {
      console.error('[admin/jobs] delete: removing crew bookings failed:', bookingError.message)
      leftover = true
    }
  }

  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  revalidatePath('/admin/media')
  const query = new URLSearchParams({ deleted: job.name })
  if (leftover) query.set('bookings_left', '1')
  redirect(`/admin/jobs?${query}`)
}

// ---------------------------------------------------------------------------
// Schedule of Values (80/20 jobs)
// ---------------------------------------------------------------------------

/**
 * Echoed `attempt` so the editor can tell "this save landed" from an older
 * success after more edits — same pattern as the media edit form.
 */
export type SaveSovState = { ok: true; attempt: number } | { ok: false; error: string } | null

const MAX_SOV_LINES = 200

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type SovLineInput = {
  id: string
  item_no: string | null
  description: string
  scheduled_value_cents: number
  previous_completed_cents: number
  this_period_cents: number
  stored_cents: number
  retainage_pct: number
}

function cents(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null
}

function parseLines(raw: string): SovLineInput[] | string {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return 'The lines did not come through. Reload the page and try again.'
  }
  if (!Array.isArray(parsed)) return 'The lines did not come through. Reload the page and try again.'
  if (parsed.length > MAX_SOV_LINES) return `That is more than ${MAX_SOV_LINES} lines — split the job.`

  const lines: SovLineInput[] = []
  const seen = new Set<string>()
  for (const [index, entry] of parsed.entries()) {
    const row = (entry ?? {}) as Record<string, unknown>
    const id = typeof row.id === 'string' && UUID.test(row.id) ? row.id.toLowerCase() : null
    if (!id || seen.has(id)) return 'Something went wrong with a line. Reload the page and try again.'
    seen.add(id)

    const scheduled = cents(row.scheduled_value_cents)
    const previous = cents(row.previous_completed_cents)
    const thisPeriod = cents(row.this_period_cents)
    const stored = cents(row.stored_cents)
    const retainage =
      typeof row.retainage_pct === 'number' && Number.isFinite(row.retainage_pct)
        ? Math.min(100, Math.max(0, row.retainage_pct))
        : null
    if (scheduled === null || previous === null || thisPeriod === null || stored === null || retainage === null) {
      return `Line ${index + 1}: every dollar amount has to be a number, 0 or more.`
    }

    const description = typeof row.description === 'string' ? row.description.trim().slice(0, 500) : ''
    const itemNo = typeof row.item_no === 'string' ? row.item_no.trim().slice(0, 40) : ''
    lines.push({
      id,
      item_no: itemNo || null,
      description,
      scheduled_value_cents: scheduled,
      previous_completed_cents: previous,
      this_period_cents: thisPeriod,
      stored_cents: stored,
      retainage_pct: retainage,
    })
  }
  return lines
}

/**
 * Replace a job's SOV with what the editor holds. Office only (RLS says the
 * same). Line ids are minted in the browser, so a line that is saved twice
 * is the same row twice — upsert on id, then delete whatever this job had
 * that the editor no longer lists. Upsert first on purpose: if the second
 * step fails the worst case is a stale extra line, never a lost one.
 */
export async function saveSov(_prev: SaveSovState, formData: FormData): Promise<SaveSovState> {
  await requireOffice()

  const attempt = Number(text(formData, 'attempt')) || 0
  const jobId = text(formData, 'job_id')
  if (!UUID.test(jobId)) return { ok: false, error: 'Reload the page and try again.' }

  const parsed = parseLines(text(formData, 'lines'))
  if (typeof parsed === 'string') return { ok: false, error: parsed }

  const supabase = await createClient()

  if (parsed.length > 0) {
    const rows = parsed.map((line, index) => ({ ...line, job_id: jobId, sort: index }))
    const { error } = await supabase.from('sov_lines').upsert(rows, { onConflict: 'id' })
    if (error) {
      console.error('[admin/jobs] sov upsert failed:', error.message)
      return { ok: false, error: `Could not save: ${error.message}` }
    }
  }

  let remove = supabase.from('sov_lines').delete().eq('job_id', jobId)
  if (parsed.length > 0) {
    remove = remove.not('id', 'in', `(${parsed.map((line) => line.id).join(',')})`)
  }
  const { error: removeError } = await remove
  if (removeError) {
    console.error('[admin/jobs] sov prune failed:', removeError.message)
    return { ok: false, error: `Saved the lines, but an old one would not delete: ${removeError.message}` }
  }

  revalidatePath('/admin')
  revalidatePath(`/admin/jobs/${jobId}`)
  return { ok: true, attempt }
}

function refreshJob(id: string) {
  revalidatePath('/admin')
  revalidatePath('/admin/jobs')
  revalidatePath(`/admin/jobs/${id}`)
  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
}

/**
 * "+ Add more dates" under the job's dates (Dave, Dec 17: "we need the option
 * to add more days like if they took a break for a couple weeks. Then come
 * back to the job. then the ability to keep adding dates"). Adds one more
 * stretch of work. With "book the crews" ticked, every crew already on the
 * job is booked on those days too (days they already have are skipped).
 * A finish left empty = one day. Office only.
 */
export async function addJobRange(formData: FormData) {
  const profile = await requireOffice()
  const id = text(formData, 'id')
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect('/admin/jobs')
  const start = text(formData, 'start')
  const end = text(formData, 'end') || start
  if (!isIsoDate(start) || !isIsoDate(end)) redirect(`/admin/jobs/${id}?range_error=missing#dates`)
  if (end < start) redirect(`/admin/jobs/${id}?range_error=order#dates`)
  const dates = everyDay(start, end)
  if (dates.length > MAX_SCHEDULED_DAYS) redirect(`/admin/jobs/${id}?range_error=too-long#dates`)

  const supabase = await createClient()
  const { data: job } = await supabase
    .from('jobs')
    .select('name, address, city, crew_id')
    .eq('id', id)
    .maybeSingle<{ name: string; address: string | null; city: string | null; crew_id: string | null }>()
  if (!job) redirect('/admin/jobs')

  const { error } = await supabase
    .from('job_date_ranges')
    .insert({ job_id: id, starts_on: start, ends_on: end, created_by: profile.id })
  if (error) {
    console.error('[admin/jobs] add date range failed:', error.message)
    redirect(`/admin/jobs/${id}?range_error=${noTable(error.code) ? 'db' : 'save'}#dates`)
  }

  let booked = 0
  let bookFailed = false
  if (formData.get('book_crews') === 'on') {
    const { data: rows, error: readError } = await readAll<{ crew_id: string; starts_on: string; ends_on: string | null }>(
      (from, to) =>
        supabase
          .from('crew_events')
          .select('crew_id, starts_on, ends_on')
          .eq('job_id', id)
          .order('starts_on')
          .order('id')
          .range(from, to)
    )
    if (readError) {
      console.error('[admin/jobs] range crew read failed:', readError.message)
      bookFailed = true
    } else {
      const byCrew = new Map<string, { starts_on: string; ends_on: string | null }[]>()
      if (job.crew_id) byCrew.set(job.crew_id, [])
      for (const row of (rows ?? []) as { crew_id: string; starts_on: string; ends_on: string | null }[]) {
        const list = byCrew.get(row.crew_id) ?? []
        list.push(row)
        byCrew.set(row.crew_id, list)
      }
      const title = job.name
      const location = [job.address, job.city].filter(Boolean).join(', ') || null
      const insert = [...byCrew].flatMap(([crewId, list]) =>
        daysToAdd(list, start, end).map((day) => ({
          crew_id: crewId,
          job_id: id,
          title,
          location,
          starts_on: day,
          ends_on: null,
          created_by: profile.id,
        }))
      )
      for (let i = 0; i < insert.length; i += 500) {
        const { error: bookError } = await supabase.from('crew_events').insert(insert.slice(i, i + 500))
        if (bookError) {
          console.error('[admin/jobs] range crew booking failed:', bookError.message)
          bookFailed = true
          break
        }
        booked += insert.slice(i, i + 500).length
      }
    }
  }

  refreshJob(id)
  const query = new URLSearchParams({ range_added: `${start}_${end}`, range_booked: String(booked) })
  if (bookFailed) query.set('range_error', 'book')
  redirect(`/admin/jobs/${id}?${query}#dates`)
}

/**
 * "Schedule days" on the job page and on a job board card (Dave, Dec 18: "Can
 * you also do this on the job card? On the job page?"). The same choice as the
 * calendar's Schedule a job: on a job that already has dates, add these days
 * as one more stretch (the default) or move the job to them; a crew picked
 * gets the days. A job with no dates yet just gets these as its dates.
 */
export async function scheduleJobDays(formData: FormData) {
  const profile = await requireOffice()
  const id = text(formData, 'id')
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect('/admin/jobs')
  const board = text(formData, 'from') === 'board'
  const backTo: (query: Record<string, string>) => never = (query) =>
    board
      ? redirect(`/admin/jobs?${new URLSearchParams({ ...query, job: id })}#job-${id}`)
      : redirect(`/admin/jobs/${id}?${new URLSearchParams(query)}#dates`)
  const start = text(formData, 'start')
  const end = text(formData, 'end') || start
  if (!isIsoDate(start) || !isIsoDate(end)) backTo({ days_error: 'missing' })
  if (end < start) backTo({ days_error: 'order' })
  const crewPick = text(formData, 'crew_id')
  if (crewPick && crewPick !== 'all' && !/^[0-9a-f-]{36}$/i.test(crewPick)) backTo({ days_error: 'save' })
  const crewId = crewPick === 'all' ? '' : crewPick

  const supabase = await createClient()
  const { data: job } = await supabase
    .from('jobs')
    .select('name, address, city, status, crew_id, start_date, end_date')
    .eq('id', id)
    .maybeSingle<{
      name: string
      address: string | null
      city: string | null
      status: JobStatus
      crew_id: string | null
      start_date: string | null
      end_date: string | null
    }>()
  if (!job) redirect('/admin/jobs')
  const today = todayInGeorgia()
  const status: JobStatus = job.status === 'bidding' ? (start <= today ? 'active' : 'upcoming') : job.status

  if (text(formData, 'job_action') !== 'move' && (job.start_date || job.end_date)) {
    if (status !== job.status) await supabase.from('jobs').update({ status }).eq('id', id)
    const result = await addDaysToJob(supabase, { id, ...job }, start, end, crewPick === 'all' ? 'all' : crewId || null, profile.id)
    refreshJob(id)
    if (!result.ok) backTo({ days_error: result.error })
    else backTo({ days_added: `${start}_${end}`, crew_days: String(result.crewDays) })
  }

  // Move the job here, or give a job with no dates its first ones.
  const next = { start_date: start, end_date: end, crew_id: crewId || job.crew_id, status }
  const { error } = await supabase.from('jobs').update(next).eq('id', id)
  if (error) {
    console.error('[admin/jobs] schedule days failed:', error.message)
    backTo({ days_error: 'save' })
  }
  const outcome = await syncCrewSchedule(
    supabase,
    { id, name: job.name, address: job.address, city: job.city, ...next },
    profile.id,
    { crew_id: job.crew_id, start_date: job.start_date, end_date: job.end_date }
  )
  refreshJob(id)
  if (outcome && 'schedule' in outcome) backTo({ days_error: outcome.schedule === 'too-long' ? 'too-long' : 'crew-move' })
  backTo({ days_moved: `${start}_${end}` })
}

/**
 * The pencil beside one of the job's later stretches (Dec 18: Dave wants to
 * keep adding, changing and removing stretches, "some jobs may take a year").
 * Saves the new start / finish, then moves every crew's days in that stretch
 * the same way the job's own dates do (lib/admin/follow-dates.ts). Days in
 * the job's other stretches are left alone. Office only.
 */
export async function updateJobRange(formData: FormData) {
  const profile = await requireOffice()
  const id = text(formData, 'id')
  const rangeId = text(formData, 'range_id')
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect('/admin/jobs')
  if (!/^[0-9a-f-]{36}$/i.test(rangeId)) redirect(`/admin/jobs/${id}#dates`)
  const start = text(formData, 'start')
  const end = text(formData, 'end') || start
  if (!isIsoDate(start) || !isIsoDate(end)) redirect(`/admin/jobs/${id}?range_error=missing#dates`)
  if (end < start) redirect(`/admin/jobs/${id}?range_error=order#dates`)
  if (everyDay(start, end).length > MAX_SCHEDULED_DAYS) redirect(`/admin/jobs/${id}?range_error=too-long#dates`)

  const supabase = await createClient()
  const [{ data: job }, { data: range }] = await Promise.all([
    supabase
      .from('jobs')
      .select('name, address, city, crew_id, start_date, end_date')
      .eq('id', id)
      .maybeSingle<{
        name: string
        address: string | null
        city: string | null
        crew_id: string | null
        start_date: string | null
        end_date: string | null
      }>(),
    supabase
      .from('job_date_ranges')
      .select('id, starts_on, ends_on')
      .eq('id', rangeId)
      .eq('job_id', id)
      .maybeSingle<{ id: string; starts_on: string; ends_on: string | null }>(),
  ])
  if (!job) redirect('/admin/jobs')
  if (!range) redirect(`/admin/jobs/${id}#dates`)
  const oldEnd = range.ends_on && range.ends_on >= range.starts_on ? range.ends_on : range.starts_on
  if (range.starts_on === start && oldEnd === end) redirect(`/admin/jobs/${id}#dates`)

  const { error } = await supabase
    .from('job_date_ranges')
    .update({ starts_on: start, ends_on: end })
    .eq('id', rangeId)
    .eq('job_id', id)
  if (error) {
    console.error('[admin/jobs] update date range failed:', error.message)
    redirect(`/admin/jobs/${id}?range_error=save#dates`)
  }

  // Days of the job's other stretches stay as they are.
  const { byJob } = await readRanges(supabase, [id])
  const others = jobSpans(
    { start_date: job.start_date, end_date: job.end_date },
    (byJob.get(id) ?? []).filter((r) => r.id !== rangeId)
  )
  const otherDays = new Set(others.flatMap((s) => everyDay(s.start, s.end)))
  const outcome = await moveCrewsWithJob(
    supabase,
    { id, ...job },
    { start: range.starts_on, end: oldEnd },
    { start, end },
    profile.id,
    [],
    otherDays
  )

  refreshJob(id)
  const failed = outcome !== null && 'schedule' in outcome
  redirect(`/admin/jobs/${id}?${failed ? 'range_error=book' : `range_changed=${start}_${end}`}#dates`)
}

/**
 * The x beside an extra stretch of work. The stretch goes, and crew days in
 * it from today on come off too, unless another stretch still covers that
 * day. Days already worked stay for billing. Asks first. Office only.
 */
export async function removeJobRange(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  const rangeId = text(formData, 'range_id')
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect('/admin/jobs')
  if (!/^[0-9a-f-]{36}$/i.test(rangeId)) redirect(`/admin/jobs/${id}#dates`)

  const supabase = await createClient()
  const { data: range } = await supabase
    .from('job_date_ranges')
    .select('id, starts_on, ends_on')
    .eq('id', rangeId)
    .eq('job_id', id)
    .maybeSingle<{ id: string; starts_on: string; ends_on: string | null }>()
  if (!range) redirect(`/admin/jobs/${id}#dates`)

  const { error } = await supabase.from('job_date_ranges').delete().eq('id', rangeId).eq('job_id', id)
  if (error) {
    console.error('[admin/jobs] remove date range failed:', error.message)
    redirect(`/admin/jobs/${id}?range_error=save#dates`)
  }

  // Days still covered by the job's own dates or another stretch stay booked.
  const { data: job } = await supabase.from('jobs').select('start_date, end_date').eq('id', id).maybeSingle<{
    start_date: string | null
    end_date: string | null
  }>()
  const { byJob } = await readRanges(supabase, [id])
  const still = new Set(jobSpans(job ?? { start_date: null, end_date: null }, byJob.get(id) ?? []).flatMap((s) => everyDay(s.start, s.end)))
  const today = todayInGeorgia()
  const from = range.starts_on > today ? range.starts_on : today
  const to = range.ends_on && range.ends_on >= range.starts_on ? range.ends_on : range.starts_on
  let failed = false
  if (from <= to) {
    const drop = everyDay(from, to).filter((d) => !still.has(d))
    if (drop.length) {
      // Single-day bookings on those days; older multi-day rows are left alone.
      const { error: delError } = await supabase
        .from('crew_events')
        .delete()
        .eq('job_id', id)
        .is('ends_on', null)
        .in('starts_on', drop)
      if (delError) {
        console.error('[admin/jobs] range crew days removal failed:', delError.message)
        failed = true
      }
    }
  }

  refreshJob(id)
  redirect(`/admin/jobs/${id}?${failed ? 'range_error=trim' : 'range_removed=1'}#dates`)
}

/**
 * Clears a finished job's drawings out of Docs (Dave, Dec 17: "when a job is
 * done, or complete. can we purge the docs, but keep all the notes, and see
 * the crews. what days they worked"). Only drawings filed under this job go;
 * its notes, scope, crew days, photos and change orders all stay. The page
 * asks first and says how many files will go. Office only, complete jobs only.
 */
export async function purgeJobDrawings(formData: FormData) {
  await requireOffice()
  const id = String(formData.get('id') ?? '')
  if (!id) redirect('/admin/jobs')
  const back = `/admin/jobs/${id}`

  const supabase = await createClient()
  const { data: job } = await supabase.from('jobs').select('status').eq('id', id).maybeSingle<{ status: string }>()
  if (!job) redirect('/admin/jobs')
  if (job.status !== 'complete') redirect(`${back}?purge_error=not-complete`)

  const { data: docs, error } = await supabase
    .from('documents')
    .select('id, storage_path')
    .eq('job_id', id)
    .limit(2000)
  if (error) {
    console.error('[admin/jobs] purge drawings read failed:', error.message)
    redirect(`${back}?purge_error=read`)
  }
  const rows = (docs ?? []) as { id: string; storage_path: string }[]
  if (!rows.length) redirect(`${back}?purged=0`)

  const paths = rows.map((row) => row.storage_path).filter(Boolean)
  for (let i = 0; i < paths.length; i += 100) {
    const { error: fileError } = await supabase.storage.from('docs').remove(paths.slice(i, i + 100))
    // A missing file should not keep its row in the folder.
    if (fileError) console.error('[admin/jobs] purge drawings files failed:', fileError.message)
  }
  const { error: rowError, count } = await supabase
    .from('documents')
    .delete({ count: 'exact' })
    .in('id', rows.map((row) => row.id))
  if (rowError) {
    console.error('[admin/jobs] purge drawings rows failed:', rowError.message)
    redirect(`${back}?purge_error=delete`)
  }

  revalidatePath('/admin/docs')
  revalidatePath('/admin')
  revalidatePath(back)
  redirect(`${back}?purged=${count ?? rows.length}`)
}
