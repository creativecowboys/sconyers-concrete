import { isSupabaseConfigured } from '@/lib/supabase/env'
import SubmitButton from '../_components/SubmitButton'
import { formatPhone, normalizePhone } from '@/lib/admin/phone'
import { requestMagicLink, requestSmsCode, verifyEmailCode, verifySmsCode } from './actions'

type Search = Record<string, string | string[] | undefined>

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

const ERRORS: Record<string, string> = {
  email: 'That does not look like an email address. Try again.',
  unconfigured:
    'The admin is not connected to its database yet, so sign-in is switched off.',
  server: 'Something went wrong on our end. Try again in a minute.',
  expired: 'That link has expired or was already used. Ask for a fresh one.',
  denied: 'That link could not be verified. Ask for a fresh one.',
  phone: 'That does not look like a phone number. Type all ten digits, area code first.',
  code: 'That code did not work. Check the text and try again, or send a new code.',
  wait: 'A code was just sent. Wait a minute before asking for another.',
  'no-access': 'This sign-in is not on the staff list, or it was removed. Ask the office to add you.',
  'email-code': 'That code did not work. Check the newest email and try again, or send a new code.',
  'sms-off': 'Text-message sign-in is not switched on yet. Sign in with your email for now.',
}

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  const params = await searchParams
  const sent = one(params.sent)
  const next = one(params.next) ?? '/admin'
  const error = one(params.error)
  const configured = isSupabaseConfigured()
  // Text-message sign-in is the main way in (Dave, Dec 17); email stays as a
  // fallback until everyone's phone is on the staff list.
  const codeFor = normalizePhone(one(params.code))
  const viaEmail = one(params.via) === 'email' || error === 'email' || error === 'sms-off'
  const keepNext = next === '/admin' ? '' : `&next=${encodeURIComponent(next)}`
  const errorNote = error ? (
    <div className="adm-note adm-note-bad adm-mb">{ERRORS[error] ?? ERRORS.server}</div>
  ) : null

  return (
    <div className="adm-login-wrap">
      <div className="adm-login">
        <h1>Sconyers staff sign-in</h1>
        <p className="adm-login-sub">
          Office and field crew only. No password — we text you a code.
        </p>

        {!configured ? (
          <div className="adm-note adm-note-warn">
            <strong>Not connected yet.</strong> This admin is waiting on its
            Supabase project. Once the environment variables are set in Vercel,
            sign-in switches on with no code change.
          </div>
        ) : codeFor ? (
          <>
            <form action={verifySmsCode}>
              {errorNote}
              <div className="adm-note adm-mb">
                If <strong>{formatPhone(codeFor)}</strong> is on the staff list, a code is on its way by text.
              </div>
              <input type="hidden" name="phone" value={codeFor} />
              <input type="hidden" name="next" value={next} />
              <label className="adm-field">
                <span className="adm-field-label">Code from the text</span>
                <input
                  type="text"
                  name="token"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  maxLength={12}
                  required
                  autoFocus
                  placeholder="123456"
                />
              </label>
              <SubmitButton className="adm-btn adm-btn-primary adm-btn-block" pendingLabel="Checking…">
                Sign in
              </SubmitButton>
            </form>
            <form action={requestSmsCode} className="adm-mt">
              <input type="hidden" name="phone" value={codeFor} />
              <input type="hidden" name="next" value={next} />
              <SubmitButton className="adm-btn adm-btn-block" pendingLabel="Sending…">
                Text me a new code
              </SubmitButton>
            </form>
            <a className="adm-btn adm-btn-block adm-mt" href={`/admin/login${keepNext ? `?${keepNext.slice(1)}` : ''}`}>
              Use a different number
            </a>
          </>
        ) : sent ? (
          <>
            <form action={verifyEmailCode}>
              {errorNote}
              <div className="adm-note adm-note-ok adm-mb">
                <strong>Check your email.</strong> If <strong>{sent}</strong> is on the staff list, a sign-in
                code is on its way. Type the code below, or tap the button in the email.
              </div>
              <input type="hidden" name="email" value={sent} />
              <input type="hidden" name="next" value={next} />
              <label className="adm-field">
                <span className="adm-field-label">Code from the email</span>
                <input
                  type="text"
                  name="token"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  maxLength={12}
                  required
                  autoFocus
                  placeholder="123456"
                />
              </label>
              <SubmitButton className="adm-btn adm-btn-primary adm-btn-block" pendingLabel="Checking…">
                Sign in
              </SubmitButton>
            </form>
            <form action={requestMagicLink} className="adm-mt">
              <input type="hidden" name="email" value={sent} />
              <input type="hidden" name="next" value={next} />
              <SubmitButton className="adm-btn adm-btn-block" pendingLabel="Sending…">
                Email me a new code
              </SubmitButton>
            </form>
            <a className="adm-btn adm-btn-block adm-mt" href={`/admin/login?via=email${keepNext}`}>
              Use a different email
            </a>
          </>
        ) : !viaEmail ? (
          <>
            <form action={requestSmsCode}>
              {errorNote}
              <input type="hidden" name="next" value={next} />
              <label className="adm-field">
                <span className="adm-field-label">Cell phone</span>
                <input
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  inputMode="tel"
                  required
                  placeholder="(770) 555-1234"
                />
              </label>
              <SubmitButton className="adm-btn adm-btn-primary adm-btn-block" pendingLabel="Sending…">
                Text me a sign-in code
              </SubmitButton>
            </form>
            <a className="adm-btn adm-btn-block adm-mt" href={`/admin/login?via=email${keepNext}`}>
              Sign in with email instead
            </a>
          </>
        ) : (
          <form action={requestMagicLink}>
            {errorNote}

            <input type="hidden" name="next" value={next} />

            <label className="adm-field">
              <span className="adm-field-label">Work email</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                required
                placeholder="you@sconyersconcrete.com"
              />
            </label>

            <SubmitButton
              className="adm-btn adm-btn-primary adm-btn-block"
              pendingLabel="Sending…"
            >
              Email me a sign-in code
            </SubmitButton>
            <a className="adm-btn adm-btn-block adm-mt" href={`/admin/login${keepNext ? `?${keepNext.slice(1)}` : ''}`}>
              Sign in with a text code instead
            </a>
          </form>
        )}

        <p className="adm-small adm-muted adm-mt-lg">
          Can&rsquo;t get in? The office has to add your phone number (or email)
          to the staff list before a code or link will send.
        </p>
      </div>
    </div>
  )
}
