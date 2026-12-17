import type { createClient } from '@/lib/supabase/server'
import { jobSpans, type DateSpan, type ExtraRange } from '@/lib/admin/job-ranges'

type Supabase = Awaited<ReturnType<typeof createClient>>

export type StoredRange = { id: string; job_id: string; starts_on: string; ends_on: string | null }

/**
 * Extra stretches of work for these jobs (job_date_ranges, Dave, Dec 17).
 * Until that table exists the read errors; every job then just has its own
 * start / finish. `ready` says whether the table is there.
 */
export async function readRanges(
  supabase: Supabase,
  jobIds: string[]
): Promise<{ byJob: Map<string, (ExtraRange & { id: string })[]>; ready: boolean }> {
  const byJob = new Map<string, (ExtraRange & { id: string })[]>()
  if (jobIds.length === 0) return { byJob, ready: true }
  const { data, error } = await supabase
    .from('job_date_ranges')
    .select('id, job_id, starts_on, ends_on')
    .in('job_id', jobIds)
    .order('starts_on')
    .limit(5000)
  if (error) {
    if (!noTable(error.code)) console.error('[admin] job date ranges read failed:', error.message)
    return { byJob, ready: false }
  }
  for (const row of (data ?? []) as StoredRange[]) {
    const list = byJob.get(row.job_id) ?? []
    list.push({ id: row.id, starts_on: row.starts_on, ends_on: row.ends_on })
    byJob.set(row.job_id, list)
  }
  return { byJob, ready: true }
}

/** The table is not there yet (its SQL has not been run). */
export function noTable(code: string | undefined) {
  return code === '42P01' || code === 'PGRST205'
}

/**
 * Every stretch of work on one job: its own dates plus job_date_ranges.
 * Used to skip the break days when a crew is booked across a break.
 */
export async function loadSpans(
  supabase: Supabase,
  job: { id: string; start_date: string | null; end_date: string | null }
): Promise<DateSpan[]> {
  const { byJob } = await readRanges(supabase, [job.id])
  return jobSpans(job, byJob.get(job.id) ?? [])
}
