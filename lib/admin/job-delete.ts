import type { createClient } from '@/lib/supabase/server'

type Supabase = Awaited<ReturnType<typeof createClient>>

/** What hangs off a job, so the delete dialog can say what goes with it. */
export type JobDeleteCounts = {
  /** crew_events rows: deleted with the job, since a crew can't be on the calendar without one */
  bookings: number
  /** sov_lines: deleted with the job (on delete cascade) */
  sovLines: number
  /** media_items: kept, unlinked, still found by the job's name in Media */
  media: number
  /** change_orders: kept, unlinked, still found by the job's name */
  changes: number
}

async function count(
  supabase: Supabase,
  table: 'crew_events' | 'sov_lines' | 'media_items' | 'change_orders',
  jobId: string
) {
  const { count: n } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq('job_id', jobId)
  return n ?? 0
}

export async function jobDeleteCounts(supabase: Supabase, jobId: string): Promise<JobDeleteCounts> {
  const [bookings, sovLines, media, changes] = await Promise.all([
    count(supabase, 'crew_events', jobId),
    count(supabase, 'sov_lines', jobId),
    count(supabase, 'media_items', jobId),
    count(supabase, 'change_orders', jobId),
  ])
  return { bookings, sovLines, media, changes }
}
