import type { createClient } from '@/lib/supabase/server'
import type { Profile } from './types'

type Supa = Awaited<ReturnType<typeof createClient>>

/**
 * What a crew login is allowed to see (Dave, Dec 17: "the crews that log in,
 * don't need to see what the other crews are doing. if they sign in as a crew
 * just see their stuff"). Null for the office, who see everything.
 *
 * A crew login's jobs are the jobs its crew is booked on, plus any job whose
 * Crew line names it. A crew login not yet linked to a crew sees no jobs.
 */
export type CrewScope = { crewId: string | null; jobIds: string[] }

export async function crewScope(supabase: Supa, profile: Profile): Promise<CrewScope | null> {
  if (profile.role === 'office') return null
  const crewId = profile.crew_id ?? null
  if (!crewId) return { crewId: null, jobIds: [] }
  const [{ data: booked }, { data: lined }] = await Promise.all([
    supabase.from('crew_events').select('job_id').eq('crew_id', crewId).not('job_id', 'is', null).limit(5000),
    supabase.from('jobs').select('id').eq('crew_id', crewId).limit(500),
  ])
  const ids = new Set<string>()
  for (const row of (booked ?? []) as { job_id: string | null }[]) if (row.job_id) ids.add(row.job_id)
  for (const row of (lined ?? []) as { id: string }[]) ids.add(row.id)
  return { crewId, jobIds: [...ids] }
}

/**
 * Narrows a documents query to what a crew login may see: shared files (no
 * job) and its own jobs' drawings. Office queries pass through.
 */
export function docsFilter(scope: CrewScope | null): string | null {
  if (!scope) return null
  return scope.jobIds.length ? `job_id.is.null,job_id.in.(${scope.jobIds.join(',')})` : 'job_id.is.null'
}
