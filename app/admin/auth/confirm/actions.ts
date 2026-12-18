'use server'

import { redirect } from 'next/navigation'
import { cleanTokenHash, emailLinkType, safeNext } from '@/lib/admin/auth-link'
import { isSupabaseConfigured } from '@/lib/supabase/env'
import { createClient } from '@/lib/supabase/server'

/**
 * Runs only when the person presses "Sign in" on the confirm page, never when
 * a mail scanner opens the emailed link.
 */
export async function confirmEmailLink(formData: FormData) {
  const tokenHash = cleanTokenHash(formData.get('token_hash'))
  const type = emailLinkType(formData.get('type'))
  const next = safeNext(formData.get('next'))
  if (!tokenHash || !type) redirect('/admin/login?via=email&error=denied')
  if (!isSupabaseConfigured()) redirect('/admin/login?error=unconfigured')

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
  if (error) {
    console.error('[admin/auth/confirm] verifyOtp failed:', error.message)
    redirect('/admin/login?via=email&error=expired')
  }
  redirect(next)
}
