'use server'

import { redirect } from 'next/navigation'
import { getOrigin } from '@/lib/admin/origin'
import { isSupabaseConfigured } from '@/lib/supabase/env'
import { createClient } from '@/lib/supabase/server'
import { cleanCode, e164, normalizePhone } from '@/lib/admin/phone'

/** Only these are honoured as a post-login destination — no open redirects. */
function safeNext(value: FormDataEntryValue | null) {
  const next = typeof value === 'string' ? value : ''
  return next.startsWith('/admin') && !next.startsWith('//') ? next : '/admin'
}

export async function requestMagicLink(formData: FormData) {
  const email =
    typeof formData.get('email') === 'string'
      ? (formData.get('email') as string).trim().toLowerCase()
      : ''
  const next = safeNext(formData.get('next'))

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    redirect('/admin/login?error=email')
  }

  if (!isSupabaseConfigured()) {
    redirect('/admin/login?error=unconfigured')
  }

  const supabase = await createClient()

  // Allowlist check first, so a link is never emailed to someone who is not on
  // it. The page shows the same "check your email" screen either way, so this
  // does not tell a stranger whether an address is on the list.
  const { data: allowed, error: rpcError } = await supabase.rpc('is_allowed_email', {
    p_email: email,
  })

  if (rpcError) {
    console.error('[admin/login] allowlist check failed:', rpcError.message)
    redirect('/admin/login?error=server')
  }

  if (allowed === true) {
    const origin = await getOrigin()
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        // The signup trigger in schema.sql refuses anyone off the allowlist, so
        // an allowlisted person can sign in the first time without anybody
        // creating an account for them.
        shouldCreateUser: true,
        emailRedirectTo: `${origin}/admin/auth/callback?next=${encodeURIComponent(next)}`,
      },
    })
    if (error) console.error('[admin/login] signInWithOtp failed:', error.message)
  }

  redirect(`/admin/login?sent=${encodeURIComponent(email)}${next === '/admin' ? '' : `&next=${encodeURIComponent(next)}`}`)
}

/**
 * Text-message sign-in, step 1 (Dave, Dec 17: "lets change login to SMS code,
 * use cowboys twilio"). Supabase Auth sends the code through the Twilio
 * account set up in Supabase (Authentication → Sign In / Providers → Phone);
 * no Twilio keys live in this app. Like the email link, a code is only sent to
 * a number on the staff list, and the next screen looks the same either way.
 */
export async function requestSmsCode(formData: FormData) {
  const raw = typeof formData.get('phone') === 'string' ? (formData.get('phone') as string) : ''
  const phone = normalizePhone(raw)
  const next = safeNext(formData.get('next'))
  const keep = next === '/admin' ? '' : `&next=${encodeURIComponent(next)}`

  if (!phone) redirect(`/admin/login?error=phone${keep}`)
  if (!isSupabaseConfigured()) redirect('/admin/login?error=unconfigured')

  const supabase = await createClient()
  const { data: allowed, error: rpcError } = await supabase.rpc('is_allowed_phone', { p_phone: phone })
  if (rpcError) {
    console.error('[admin/login] phone allowlist check failed:', rpcError.message)
    // Most likely the one-time database update for phones has not run yet.
    redirect(`/admin/login?error=sms-off${keep}`)
  }

  if (allowed === true) {
    const { error } = await supabase.auth.signInWithOtp({
      phone: e164(phone),
      options: { shouldCreateUser: true, channel: 'sms' },
    })
    if (error) {
      console.error('[admin/login] sms signInWithOtp failed:', error.message)
      // Texting is not switched on in Supabase yet, or Twilio refused it.
      if (/provider|disabled|not enabled|twilio|sms/i.test(error.message)) {
        redirect(`/admin/login?error=sms-off${keep}`)
      }
      if (/rate|too many|seconds/i.test(error.message)) redirect(`/admin/login?error=wait${keep}`)
    }
  }

  redirect(`/admin/login?code=${phone}${keep}`)
}

/** Text-message sign-in, step 2: the code they got by text. */
export async function verifySmsCode(formData: FormData) {
  const phone = normalizePhone(typeof formData.get('phone') === 'string' ? (formData.get('phone') as string) : '')
  const token = cleanCode(typeof formData.get('token') === 'string' ? (formData.get('token') as string) : '')
  const next = safeNext(formData.get('next'))
  const keep = next === '/admin' ? '' : `&next=${encodeURIComponent(next)}`
  if (!phone) redirect(`/admin/login?error=phone${keep}`)
  if (!token) redirect(`/admin/login?code=${phone}&error=code${keep}`)

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({ phone: e164(phone), token, type: 'sms' })
  if (error) {
    console.error('[admin/login] sms verifyOtp failed:', error.message)
    redirect(`/admin/login?code=${phone}&error=code${keep}`)
  }
  redirect(next)
}

/**
 * Email sign-in, step 2: the 6-digit code printed in the email (Dec 18). It
 * works even when Outlook's link scanner has already opened the email's link,
 * and on any device, not only the browser that asked.
 */
export async function verifyEmailCode(formData: FormData) {
  const email =
    typeof formData.get('email') === 'string' ? (formData.get('email') as string).trim().toLowerCase() : ''
  const token = cleanCode(typeof formData.get('token') === 'string' ? (formData.get('token') as string) : '')
  const next = safeNext(formData.get('next'))
  const keep = next === '/admin' ? '' : `&next=${encodeURIComponent(next)}`
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect(`/admin/login?via=email&error=email${keep}`)
  const back = `/admin/login?sent=${encodeURIComponent(email)}${keep}`
  if (!token) redirect(`${back}&error=email-code`)
  if (!isSupabaseConfigured()) redirect('/admin/login?error=unconfigured')

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
  if (error) {
    console.error('[admin/login] email verifyOtp failed:', error.message)
    redirect(`${back}&error=email-code`)
  }
  redirect(next)
}
