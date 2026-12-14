import { requireOffice } from '@/lib/admin/auth'
import { todayInGeorgia } from '@/lib/admin/format'
import { addDays, isIsoDate, mondayOf } from '@/lib/admin/week'
import { createClient } from '@/lib/supabase/server'
import ScheduleBoard, { type BoardCrew, type BoardEvent } from './ScheduleBoard'

type Search = Record<string, string | string[] | undefined>

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  await requireOffice()
  const params = await searchParams
  const requested = Array.isArray(params.week) ? params.week[0] : params.week

  const today = todayInGeorgia()
  const monday = mondayOf(isIsoDate(requested) ? requested : today)
  const sunday = addDays(monday, 6)
  const supabase = await createClient()
  const [{ data: crews }, { data: events }] = await Promise.all([
    supabase.from('crews').select('id, name').eq('active', true).order('name'),
    // Anything that starts by Sunday and hasn't ended before Monday. An entry
    // with no end date is a single day, so it only counts if it starts this week.
    supabase
      .from('crew_events')
      .select('id, crew_id, job_id, title, location, starts_on, ends_on, start_time, jobs(name)')
      .lte('starts_on', sunday)
      .or(`ends_on.gte.${monday},starts_on.gte.${monday}`)
      .order('starts_on')
      .order('start_time', { nullsFirst: true })
      .limit(1000),
  ])

  return (
    <ScheduleBoard
      crews={(crews ?? []) as BoardCrew[]}
      events={(events ?? []) as unknown as BoardEvent[]}
      monday={monday}
      today={today}
    />
  )
}
