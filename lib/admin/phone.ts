/**
 * Phone numbers for text-message sign-in (Dave, Dec 17: "lets change login to
 * SMS code, use cowboys twilio"). Stored the way Supabase Auth keeps them:
 * digits only with the country code and no "+", e.g. "17705551234". A plain
 * 10-digit number is taken as US. No imports so the tests can load this file.
 */

/** "(770) 555-1234" → "17705551234"; "" when it can't be a phone number. */
export function normalizePhone(input: string | null | undefined): string {
  const digits = (input ?? '').replace(/\D/g, '')
  if (digits.length === 10) return `1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return digits
  if (digits.length >= 11 && digits.length <= 15 && (input ?? '').trim().startsWith('+')) return digits
  return ''
}

/** What Supabase's sign-in calls take: "+17705551234". */
export function e164(phone: string) {
  return `+${phone}`
}

/** "17705551234" → "(770) 555-1234"; other countries as "+44…". */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return ''
  if (phone.length === 11 && phone.startsWith('1')) {
    return `(${phone.slice(1, 4)}) ${phone.slice(4, 7)}-${phone.slice(7)}`
  }
  return `+${phone}`
}

/** A six-digit (or up to ten) code from whatever was typed or pasted. */
export function cleanCode(input: string | null | undefined): string {
  const digits = (input ?? '').replace(/\D/g, '')
  return digits.length >= 6 && digits.length <= 10 ? digits : ''
}
