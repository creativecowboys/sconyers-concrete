/**
 * A job's scope of work (Dave, Dec 17: "on the job creation page, we need to
 * add in a scope field. Something chip can add scopes"). One scope per line.
 *
 * It lives in its own column, jobs.scope, added by a one-line update to the
 * database (supabase/schema.sql). Until that update has been run, reading
 * and writing it here fail quietly, so the rest of the job still loads and
 * saves; the page says the scope did not save.
 */

import type { createClient } from '@/lib/supabase/server'

type Supabase = Awaited<ReturnType<typeof createClient>>

/** The job's scope, and whether the database has the column yet. */
export async function readScope(supabase: Supabase, jobId: string): Promise<{ scope: string | null; ready: boolean }> {
  const { data, error } = await supabase.from('jobs').select('scope').eq('id', jobId).maybeSingle<{ scope: string | null }>()
  if (error) return { scope: null, ready: false }
  return { scope: data?.scope ?? null, ready: true }
}

/** Saves the scope. False when it did not save (usually: column not added yet). */
export async function writeScope(supabase: Supabase, jobId: string, scope: string | null): Promise<boolean> {
  const { error } = await supabase.from('jobs').update({ scope }).eq('id', jobId)
  if (error) console.error('[admin/jobs] scope save failed:', error.message)
  return !error
}

/** The scope as lines, blanks dropped, for showing as a list. */
export function scopeLines(scope: string | null): string[] {
  return (scope ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean)
}
