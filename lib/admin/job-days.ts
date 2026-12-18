/**
 * Adds days to a job that already has dates, as one more stretch of work,
 * and books crews on them (Dec 18, Josh: scheduling the same job again "replaces
 * previous date"). Used by the calendar's Schedule a job and by Schedule days
 * on the job page and the job board. The crew picked gets the days; 'all'
 * books every crew already on the job (and its Crew line); null books no crew,
 * so the job is on the calendar with no crew yet (Dave, Dec 18: "They need to
 * be able to have a job go on the calendar without a crew.").
 */

import { MAX_SCHEDULED_DAYS } from '@/lib/admin/crew-schedule'
import { daysToAdd, everyDay } from '@/lib/admin/crew-range'
import { noTable, loadSpans } from '@/lib/admin/job-ranges-server'
import { readAll } from '@/lib/admin/read-all'
import type { createClient } from '@/lib/supabase/server'

type Supabase = Awaited<ReturnType<typeof createClient>>

export type AddDaysJob = {
  id: string
  name: string
  address: string | null
  city: string | null
  crew_id: string | null
  start_date: string | null
  end_date: string | null
}

export type AddDaysResult =
  | { ok: true; crewDays: number }
  | { ok: false; error: 'too-long' | 'ranges-db' | 'save' | 'crew-move' }

export async function addDaysToJob(
  supabase: Supabase,
  job: AddDaysJob,
  start: string,
  end: string,
  crewId: string | 'all' | null,
  createdBy: string
): Promise<AddDaysResult> {
  const newDays = everyDay(start, end)
  if (newDays.length > MAX_SCHEDULED_DAYS) return { ok: false, error: 'too-long' }

  // A stretch only when some of the days are not already work days.
  const spans = await loadSpans(supabase, job)
  const covered = new Set(spans.flatMap((s) => everyDay(s.start, s.end)))
  if (newDays.some((d) => !covered.has(d))) {
    const { error } = await supabase
      .from('job_date_ranges')
      .insert({ job_id: job.id, starts_on: start, ends_on: end, created_by: createdBy })
    if (error) {
      console.error('[admin] add job dates failed:', error.message)
      return { ok: false, error: noTable(error.code) ? 'ranges-db' : 'save' }
    }
  }

  if (crewId === null) return { ok: true, crewDays: 0 }

  const { data: rows, error: readError } = await readAll<{ crew_id: string; starts_on: string; ends_on: string | null }>(
    (from, to) =>
      supabase
        .from('crew_events')
        .select('crew_id, starts_on, ends_on')
        .eq('job_id', job.id)
        .order('starts_on')
        .order('id')
        .range(from, to)
  )
  if (readError) {
    console.error('[admin] crew read for added days failed:', readError.message)
    return { ok: false, error: 'crew-move' }
  }
  const byCrew = new Map<string, { starts_on: string; ends_on: string | null }[]>()
  const one = crewId === 'all' ? null : crewId
  for (const id of one ? [one] : job.crew_id ? [job.crew_id] : []) byCrew.set(id, [])
  for (const row of rows) {
    if (one && row.crew_id !== one) continue
    const list = byCrew.get(row.crew_id) ?? []
    list.push(row)
    byCrew.set(row.crew_id, list)
  }
  const location = [job.address, job.city].filter(Boolean).join(', ') || null
  const insert = [...byCrew].flatMap(([id, list]) =>
    daysToAdd(list, start, end).map((day) => ({
      crew_id: id,
      job_id: job.id,
      title: job.name,
      location,
      starts_on: day,
      ends_on: null,
      created_by: createdBy,
    }))
  )
  for (let i = 0; i < insert.length; i += 500) {
    const { error } = await supabase.from('crew_events').insert(insert.slice(i, i + 500))
    if (error) {
      console.error('[admin] crew booking for added days failed:', error.message)
      return { ok: false, error: 'crew-move' }
    }
  }
  return { ok: true, crewDays: insert.length }
}
