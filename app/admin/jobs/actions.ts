'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { type ScheduleKey } from '@/lib/admin/crew-schedule'
import { planClearFrom, type CrewRow } from '@/lib/admin/crew-range'
import { todayInGeorgia } from '@/lib/admin/format'
import { writeScope } from '@/lib/admin/job-scope'
import { syncCrewSchedule, type ScheduleOutcome } from '@/lib/admin/job-schedule-sync'
import { dollarsToCents, parsePercent } from '@/lib/admin/money'
import { JOB_STATUSES, JOB_TYPES, type JobStatus, type JobType } from '@/lib/admin/types'
import { isIsoDate } from '@/lib/admin/week'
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
