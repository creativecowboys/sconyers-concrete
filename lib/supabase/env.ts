/**
 * Supabase configuration, read once and shared.
 *
 * The admin is built ahead of the Supabase project existing, so nothing here
 * throws at import time — `isSupabaseConfigured` lets the admin render an
 * honest "not connected yet" screen instead of a 500 on a preview deploy.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''

/**
 * Keep people signed in on their own phone (Dave, Dec 18: "once they sign in
 * ... that device doesn't need to re sign in"). The sign-in cookie lasts 400
 * days, the longest browsers allow, and every visit renews it. Removing a
 * login on the Crews page still locks that person out on their next visit.
 */
export const SESSION_COOKIE_OPTIONS = { maxAge: 60 * 60 * 24 * 400 }

export function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
}

/** Buckets created by supabase/schema.sql. Both private. */
export const MEDIA_BUCKET = 'job-media'
/** The shared Docs folder — QR codes, forms, anything worth having on a phone. */
export const DOCS_BUCKET = 'docs'
