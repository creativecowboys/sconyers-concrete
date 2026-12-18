import SubmitButton from '../../_components/SubmitButton'
import { cleanTokenHash, emailLinkType, safeNext } from '@/lib/admin/auth-link'
import { confirmEmailLink } from './actions'

type Search = Record<string, string | string[] | undefined>

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export const dynamic = 'force-dynamic'

/**
 * Where the emailed sign-in link lands. It signs in only when the button is
 * pressed, so Outlook's link scanner opening the link first can't use it up.
 */
export default async function ConfirmSignInPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams
  const tokenHash = cleanTokenHash(one(params.token_hash))
  const type = emailLinkType(one(params.type))
  const next = safeNext(one(params.next))
  const ok = Boolean(tokenHash && type)

  return (
    <div className="adm-login-wrap">
      <div className="adm-login">
        <h1>Sconyers staff sign-in</h1>
        {ok ? (
          <form action={confirmEmailLink}>
            <p className="adm-login-sub">Tap the button to finish signing in.</p>
            <input type="hidden" name="token_hash" value={tokenHash} />
            <input type="hidden" name="type" value={type ?? ''} />
            <input type="hidden" name="next" value={next} />
            <SubmitButton className="adm-btn adm-btn-primary adm-btn-block" pendingLabel="Signing in…">
              Sign in
            </SubmitButton>
          </form>
        ) : (
          <>
            <div className="adm-note adm-note-bad adm-mb">That link could not be read. Ask for a fresh one.</div>
            <a className="adm-btn adm-btn-primary adm-btn-block" href="/admin/login?via=email">
              Back to sign-in
            </a>
          </>
        )}
      </div>
    </div>
  )
}
