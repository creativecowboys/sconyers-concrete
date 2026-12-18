/**
 * Small helpers for the emailed sign-in. Kept free of Next/Supabase imports so
 * they can be unit-tested.
 */

/** Only these are honoured as a post-login destination — no open redirects. */
export function safeNext(value: unknown): string {
  const next = typeof value === 'string' ? value : ''
  return next.startsWith('/admin') && !next.startsWith('//') && !next.startsWith('/admin\\') ? next : '/admin'
}

const EMAIL_TYPES = ['email', 'magiclink', 'signup', 'invite', 'recovery', 'email_change'] as const
export type EmailLinkType = (typeof EMAIL_TYPES)[number]

/** The `type` on an emailed link, or null if it is not one we know. */
export function emailLinkType(value: unknown): EmailLinkType | null {
  return typeof value === 'string' && (EMAIL_TYPES as readonly string[]).includes(value)
    ? (value as EmailLinkType)
    : null
}

/** A token_hash from the email: letters, digits, `_` and `-` only. */
export function cleanTokenHash(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,200}$/.test(value) ? value : ''
}

/** The page the emailed link opens. It shows a button and signs in only on the press. */
export function confirmPath(tokenHash: string, type: EmailLinkType, next: string): string {
  const q = new URLSearchParams({ token_hash: tokenHash, type })
  if (next !== '/admin') q.set('next', next)
  return `/admin/auth/confirm?${q.toString()}`
}
