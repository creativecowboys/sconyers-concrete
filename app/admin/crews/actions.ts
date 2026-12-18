'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { createClient } from '@/lib/supabase/server'
import { everyDay } from '@/lib/admin/crew-range'
import { skipBreaks } from '@/lib/admin/job-ranges'
import { loadSpans } from '@/lib/admin/job-ranges-server'
import { isIsoDate } from '@/lib/admin/week'
import { normalizePhone } from '@/lib/admin/phone'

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
  const { data: job } = await supabase
    .from('jobs')
    .select('id, start_date, end_date')
    .eq('id', jobId)
    .maybeSingle<{ id: string; start_date: string | null; end_date: string | null }>()
  if (!job) redirect('/admin/crews?error=job')

  const row = {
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
  }
  // Across a break between the job's stretches of work (Dec 17), book the
  // days one by one and leave the break days out.
  let rows = [row]
  if (endsOn && endsOn > startsOn) {
    const spans = await loadSpans(supabase, job)
    const all = everyDay(startsOn, endsOn)
    const kept = skipBreaks(all, spans)
    if (kept.length < all.length) rows = kept.map((day) => ({ ...row, starts_on: day, ends_on: null }))
  }
  const { error } = rows.length ? await supabase.from('crew_events').insert(rows) : { error: null }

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
    if (error) {
      // Dec 18: say so on screen instead of looking like it worked.
      console.error('[admin/crews] delete event failed:', error.message)
      revalidatePath('/admin/crews')
      redirect('/admin/crews?error=remove')
    }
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

/**
 * Crew logins (Dave, Dec 17: "The crew logins don't need to see the billing
 * or in the job board, just schedule and drawings are ok"). A crew login is
 * the `field` role: it sees the home calendar (look only), photo upload and
 * Docs. Adding one puts the email on the sign-in allowlist; they sign in with
 * the emailed link like everyone else. Office logins are never touched here.
 */
function cleanEmail(formData: FormData) {
  const email = text(formData, 'email').toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

export async function addCrewLogin(formData: FormData) {
  await requireOffice()
  const email = cleanEmail(formData)
  if (!email) redirect('/admin/crews?error=login-email#logins')
  const fullName = text(formData, 'full_name') || null
  const rawPhone = text(formData, 'phone')
  const phone = normalizePhone(rawPhone)
  if (rawPhone && !phone) redirect('/admin/crews?error=login-phone#logins')

  const supabase = await createClient()
  const [{ data: invite }, { data: profile }] = await Promise.all([
    supabase.from('admin_invites').select('role').eq('email', email).maybeSingle<{ role: string }>(),
    supabase.from('profiles').select('role').eq('email', email).maybeSingle<{ role: string }>(),
  ])
  if (invite?.role === 'office' || profile?.role === 'office') {
    redirect('/admin/crews?error=login-office#logins')
  }

  const crewId = uuidOrNull(text(formData, 'crew_id'))
  const { error } = await supabase
    .from('admin_invites')
    .upsert(
      { email, role: 'field', full_name: fullName, ...(phone ? { phone } : {}), ...(crewId ? { crew_id: crewId } : {}) },
      { onConflict: 'email' }
    )
  if (error) {
    console.error('[admin/crews] add crew login failed:', error.message)
    redirect(`/admin/crews?error=${error.code === '23505' ? 'phone-taken' : phone && /phone/i.test(error.message) ? 'phone-db' : crewId && /crew_id/.test(error.message) ? 'crew-db' : 'login-save'}#logins`)
  }
  // Someone removed earlier and added back: let them in again.
  if (profile) {
    const { error: wake } = await supabase
      .from('profiles')
      .update({ active: true, ...(fullName ? { full_name: fullName } : {}), ...(crewId ? { crew_id: crewId } : {}) })
      .eq('email', email)
      .eq('role', 'field')
    if (wake) console.error('[admin/crews] reactivate crew login failed:', wake.message)
  }

  revalidatePath('/admin/crews')
  redirect(`/admin/crews?login=added&who=${encodeURIComponent(email)}#logins`)
}

export async function removeCrewLogin(formData: FormData) {
  await requireOffice()
  const email = cleanEmail(formData)
  if (!email) redirect('/admin/crews#logins')

  const supabase = await createClient()
  // Off the allowlist (no new sign-in links) and switched off (an open
  // session stops working on the next page load). Field role only.
  const [{ error: inviteError }, { error: profileError }] = await Promise.all([
    supabase.from('admin_invites').delete().eq('email', email).eq('role', 'field'),
    supabase.from('profiles').update({ active: false }).eq('email', email).eq('role', 'field'),
  ])
  if (inviteError || profileError) {
    console.error('[admin/crews] remove crew login failed:', inviteError?.message ?? profileError?.message)
    redirect('/admin/crews?error=login-save#logins')
  }

  revalidatePath('/admin/crews')
  redirect(`/admin/crews?login=removed&who=${encodeURIComponent(email)}#logins`)
}

/**
 * The cell number someone signs in with by text (Dave, Dec 17: "lets change
 * login to SMS code"). Works for every login, office and crew; it changes
 * only the phone, never anyone's role. Empty clears it. Office only.
 */
export async function setLoginPhone(formData: FormData) {
  await requireOffice()
  const email = cleanEmail(formData)
  if (!email) redirect('/admin/crews#phones')
  const raw = text(formData, 'phone')
  const phone = normalizePhone(raw)
  if (raw && !phone) redirect(`/admin/crews?error=login-phone&who=${encodeURIComponent(email)}#phones`)

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('admin_invites')
    .update({ phone: phone || null })
    .eq('email', email)
    .select('email')
  if (error) {
    console.error('[admin/crews] set login phone failed:', error.message)
    const kind = error.code === '23505' ? 'phone-taken' : /phone/i.test(error.message) ? 'phone-db' : 'login-save'
    redirect(`/admin/crews?error=${kind}&who=${encodeURIComponent(email)}#phones`)
  }
  if (!data?.length) redirect(`/admin/crews?error=login-save&who=${encodeURIComponent(email)}#phones`)

  revalidatePath('/admin/crews')
  redirect(`/admin/crews?phone=${phone ? 'saved' : 'cleared'}&who=${encodeURIComponent(email)}#phones`)
}

function uuidOrNull(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null
}

/**
 * Which crew a crew login belongs to (Dave, Dec 17: "if they sign in as a crew
 * just see their stuff"). Sets it on the allowlist, for their first sign-in,
 * and on their account if they have signed in already. Field logins only.
 */
export async function setLoginCrew(formData: FormData) {
  await requireOffice()
  const email = cleanEmail(formData)
  if (!email) redirect('/admin/crews#logins')
  const crewId = uuidOrNull(text(formData, 'crew_id'))

  const supabase = await createClient()
  const [{ error: inviteError }, { error: profileError }] = await Promise.all([
    supabase.from('admin_invites').update({ crew_id: crewId }).eq('email', email).eq('role', 'field'),
    supabase.from('profiles').update({ crew_id: crewId }).eq('email', email).eq('role', 'field'),
  ])
  const problem = inviteError ?? profileError
  if (problem) {
    console.error('[admin/crews] set login crew failed:', problem.message)
    redirect(`/admin/crews?error=${/crew_id/.test(problem.message) ? 'crew-db' : 'login-save'}#logins`)
  }
  revalidatePath('/admin/crews')
  redirect(`/admin/crews?login=crew&who=${encodeURIComponent(email)}#logins`)
}

