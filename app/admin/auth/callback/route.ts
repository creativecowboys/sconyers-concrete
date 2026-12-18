import { NextResponse, type NextRequest } from 'next/server'
import { cleanTokenHash, confirmPath, emailLinkType } from '@/lib/admin/auth-link'
import { isSupabaseConfigured } from '@/lib/supabase/env'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

function safeNext(value: string | null) {
  return value && value.startsWith('/admin') && !value.startsWith('//') ? value : '/admin'
}

/**
 * Where the emailed sign-in link lands. Handles both shapes Supabase can send:
 * the PKCE `?code=` (the default) and `?token_hash=&type=` if the email
 * template is ever switched over.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const next = safeNext(searchParams.get('next'))

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(new URL('/admin/login?error=unconfigured', origin))
  }

  const supabase = await createClient()

  const code = searchParams.get('code')
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(new URL(next, origin))
    console.error('[admin/auth] code exchange failed:', error.message)
    return NextResponse.redirect(new URL('/admin/login?error=expired', origin))
  }

  // Email link from the updated template (Dec 18). Outlook and other mail
  // scanners open links before the person taps them, which used up the
  // one-time link (Josh, Dec 18). So opening the link no longer signs in: it
  // goes to a page with a "Sign in" button, and only the press uses the token.
  const tokenHash = cleanTokenHash(searchParams.get('token_hash'))
  const type = emailLinkType(searchParams.get('type'))
  if (tokenHash && type) {
    return NextResponse.redirect(new URL(confirmPath(tokenHash, type, next), origin))
  }

  return NextResponse.redirect(new URL('/admin/login?error=denied', origin))
}
