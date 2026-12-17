'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { createClient } from '@/lib/supabase/server'
import { isIsoDate } from '@/lib/admin/week'

function text(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

export async function createCrew(formData: FormData) {
  await requireOffice()
  const name = text(formData, 'name')
  if (!name) redirect('/admin/crews?error=crew-name')

  const supabase = await createClient()
  const { error } = await supabase.from('crews').insert({ name })
  if (error) {
    console.error('[admin/crews] create crew failed:', error.message)
    redirect('/admin/crews?error=save')
  }

  revalidatePath('/admin/crews')
  redirect('/admin/crews')
}

/**
 * New feed token. The old subscription URL stops working immediately, which is
 * the point — it is what you do when a phone goes missing.
 */
export async function rotateFeedToken(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  if (!id) redirect('/admin/crews')

  const supabase = await createClient()
  const { error } = await supabase
    .from('crews')
    .update({ feed_token: crypto.randomUUID() })
    .eq('id', id)

  if (error) console.error('[admin/crews] token rotation failed:', error.message)

  revalidatePath('/admin/crews')
  redirect('/admin/crews?rotated=1')
}

export async function createCrewEvent(formData: FormData) {
  const profile = await requireOffice()

  const crewId = text(formData, 'crew_id')
  const title = text(formData, 'title')
  const startsOn = text(formData, 'starts_on')

  const jobId = text(formData, 'job_id')
  // A crew always goes on a job (Dave, Dec 17: "the crews should not be able
  // to be on the caledar, without being attached to a job").
  if (!crewId || !jobId || !title || !startsOn) redirect('/admin/crews?error=event')
  const endsOn = text(formData, 'ends_on')
  const startTime = text(formData, 'start_time')
  const endTime = text(formData, 'end_time')

  const supabase = await createClient()
  const { data: job } = await supabase.from('jobs').select('id').eq('id', jobId).maybeSingle()
  if (!job) redirect('/admin/crews?error=job')

  const { error } = await supabase.from('crew_events').insert({
    crew_id: crewId,
    job_id: jobId,
    title,
    location: text(formData, 'location') || null,
    notes: text(formData, 'notes') || null,
    starts_on: startsOn,
    ends_on: endsOn || null,
    start_time: startTime || null,
    end_time: endTime || null,
    created_by: profile.id,
  })

  if (error) {
    console.error('[admin/crews] create event failed:', error.message)
    redirect('/admin/crews?error=save')
  }

  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  // Came from the schedule board's "+": go back to that week.
  const back = text(formData, 'back')
  redirect(isIsoDate(back) ? `/admin/schedule?week=${back}` : '/admin/crews')
}

/**
 * Remove an entry, or a run of back-to-back days, from a crew's board. No redirect: the Crews page refreshes
 * in place and keeps its scroll, so Dave can remove one after another without
 * being sent back to the top (Dec 17: "it needs to just stay on the card, so i
 * can keep removing as needed").
 */
export async function deleteCrewEvent(formData: FormData) {
  await requireOffice()
  // One card can stand for several back-to-back days, so several ids.
  const ids = formData
    .getAll('id')
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    .map((v) => v.trim())
  if (ids.length === 0) return

  const supabase = await createClient()
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('crew_events').delete().in('id', ids.slice(i, i + 200))
    if (error) console.error('[admin/crews] delete event failed:', error.message)
  }

  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  revalidatePath('/admin')
  revalidatePath('/admin/jobs', 'layout')
}

export async function updateCrew(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  const name = text(formData, 'name')
  if (!id) redirect('/admin/crews')
  if (!name) redirect('/admin/crews?error=crew-name')

  const supabase = await createClient()
  const { error } = await supabase.from('crews').update({ name }).eq('id', id)
  if (error) {
    console.error('[admin/crews] rename failed:', error.message)
    redirect('/admin/crews?error=save')
  }

  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  revalidatePath('/admin')
  redirect('/admin/crews?saved=1')
}

/**
 * Deletes the crew. Its schedule entries go with it (on delete cascade) and any
 * job that had it as the crew is left with no crew (on delete set null). The
 * form makes you tick a box first, so a stray tap can't do it.
 */
export async function deleteCrew(formData: FormData) {
  await requireOffice()
  const id = text(formData, 'id')
  if (!id) redirect('/admin/crews')
  if (text(formData, 'confirm') !== 'yes') redirect('/admin/crews?error=confirm')

  const supabase = await createClient()
  const { error } = await supabase.from('crews').delete().eq('id', id)
  if (error) {
    console.error('[admin/crews] delete crew failed:', error.message)
    redirect('/admin/crews?error=save')
  }

  revalidatePath('/admin/crews')
  revalidatePath('/admin/schedule')
  revalidatePath('/admin')
  redirect('/admin/crews?deleted=1')
}
