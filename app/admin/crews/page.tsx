import { requireOffice } from '@/lib/admin/auth'
import { formatDate } from '@/lib/admin/format'
import { getOrigin } from '@/lib/admin/origin'
import type { Crew } from '@/lib/admin/types'
import { createClient } from '@/lib/supabase/server'
import { isIsoDate } from '@/lib/admin/week'
import { boardRuns } from '@/lib/admin/crew-runs'
import { formatPhone } from '@/lib/admin/phone'
import { lastWorkDay } from '@/lib/admin/job-ranges'
import { readRanges } from '@/lib/admin/job-ranges-server'
import CrewHeader from './CrewHeader'
import JobAndDates, { type DatedJob } from './JobAndDates'
import CopyField from '../_components/CopyField'
import SubmitButton from '../_components/SubmitButton'
import {
  createCrew,
  addCrewLogin,
  setLoginPhone,
  setLoginCrew,
  createCrewEvent,
  deleteCrewEvent,
  removeCrewLogin,
  rotateFeedToken,
} from './actions'

type Search = Record<string, string | string[] | undefined>

type EventRow = {
  id: string
  crew_id: string
  job_id: string | null
  title: string
  location: string | null
  notes: string | null
  starts_on: string
  ends_on: string | null
  start_time: string | null
  end_time: string | null
}

const ERRORS: Record<string, string> = {
  'crew-name': 'Give the crew a name.',
  event: 'A schedule entry needs a crew, a job, a title and a start date.',
  job: 'Pick the job the crew is on. If it just got deleted, reload the page.',
  save: 'That did not save. Try again.',
  remove: 'That crew day did not come off the calendar. Reload the page and try again.',
  confirm: 'Confirm before deleting a crew.',
  'login-email': 'Type a full email address for the crew login.',
  'login-office': 'That email is an office login, so it stays as it is. Use another email for the crew login.',
  'login-save': 'The crew login did not save. Try again.',
  'crew-db': 'Linking a login to a crew needs a one-time database update first. Ask Creative Cowboys for it.',
}

/** Shown in the Sign-in phones section, next to the list. */
const PHONE_ERRORS: Record<string, string> = {
  'login-phone': 'That does not look like a cell number. Type all ten digits, area code first.',
  'phone-taken': 'That number is already on someone else’s login. Each person needs their own cell number.',
  'phone-db': 'Phones need a one-time database update before they can save. Ask Creative Cowboys for it.',
}

type LoginRow = { email: string; full_name: string | null; signedIn: boolean; crewId?: string | null }

/** "08:00:00" → "8:00 AM". */
function clockLabel(time: string | null) {
  if (!time) return null
  const [hourText, minute] = time.split(':')
  const hour = Number(hourText)
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const twelve = hour % 12 === 0 ? 12 : hour % 12
  return `${twelve}:${minute} ${suffix}`
}

export default async function CrewsPage({
  searchParams,
}: {
  searchParams: Promise<Search>
}) {
  await requireOffice()
  const params = await searchParams
  const error = Array.isArray(params.error) ? params.error[0] : params.error
  const rotated = (Array.isArray(params.rotated) ? params.rotated[0] : params.rotated) === '1'
  const saved = (Array.isArray(params.saved) ? params.saved[0] : params.saved) === '1'
  const deleted = (Array.isArray(params.deleted) ? params.deleted[0] : params.deleted) === '1'
  // Prefill from the schedule board's "+" (crew, day, and the week to go back to).
  const pick = (key: string) => (Array.isArray(params[key]) ? params[key]?.[0] : params[key]) as string | undefined
  const prefillCrew = pick('crew') ?? ''
  const prefillDay = isIsoDate(pick('on')) ? pick('on') : ''
  const back = isIsoDate(pick('back')) ? pick('back') : ''

  const origin = await getOrigin()
  const supabase = await createClient()

  const loginNote = pick('login')
  const phoneNote = pick('phone')
  const loginWho = pick('who') ?? ''

  const [{ data: crews }, { data: events }, { data: jobs }, { data: invites }, { data: fieldProfiles }] = await Promise.all([
    supabase.from('crews').select('id, name, feed_token, active').order('name'),
    supabase
      .from('crew_events')
      .select('id, crew_id, job_id, title, location, notes, starts_on, ends_on, start_time, end_time')
      .gte('starts_on', new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10))
      .order('starts_on')
      .limit(2000),
    supabase
      .from('jobs')
      .select('id, name, start_date, end_date')
      .in('status', ['bidding', 'upcoming', 'active', 'on_hold'])
      .order('name')
      .limit(300),
    supabase.from('admin_invites').select('email, full_name').eq('role', 'field').order('email').limit(500),
    supabase.from('profiles').select('email, full_name, active').eq('role', 'field').limit(500),
  ])

  // Jobs with more dates (job_date_ranges, Dec 17): a crew defaults to the
  // last day of work.
  const { byJob: moreDates } = await readRanges(
    supabase,
    ((jobs ?? []) as DatedJob[]).map((j) => j.id)
  )
  const datedJobs = ((jobs ?? []) as DatedJob[]).map((job) => {
    const more = moreDates.get(job.id)
    return more?.length ? { ...job, last_day: lastWorkDay(job, more) } : job
  })

  // Crew logins: everyone on the allowlist as field, plus any field login
  // still switched on without an allowlist row, so nobody is left out.
  const profileByEmail = new Map(
    ((fieldProfiles ?? []) as { email: string; full_name: string | null; active: boolean }[]).map((p) => [
      p.email.toLowerCase(),
      p,
    ])
  )
  const logins = new Map<string, LoginRow>()
  for (const invite of (invites ?? []) as { email: string; full_name: string | null }[]) {
    const p = profileByEmail.get(invite.email.toLowerCase())
    logins.set(invite.email.toLowerCase(), {
      email: invite.email,
      full_name: invite.full_name ?? p?.full_name ?? null,
      signedIn: Boolean(p?.active),
    })
  }
  for (const [email, p] of profileByEmail) {
    if (p.active && !logins.has(email)) logins.set(email, { email: p.email, full_name: p.full_name, signedIn: true })
  }
  // Which crew each login belongs to (Dec 17). Needs the database update;
  // until then the column is missing and every login shows as not linked.
  const [{ data: inviteCrews, error: crewColError }, { data: profileCrews }] = await Promise.all([
    supabase.from('admin_invites').select('email, crew_id').eq('role', 'field').limit(500),
    supabase.from('profiles').select('email, crew_id').eq('role', 'field').limit(500),
  ])
  const crewOf = new Map<string, string | null>()
  for (const row of (profileCrews ?? []) as { email: string; crew_id: string | null }[]) crewOf.set(row.email.toLowerCase(), row.crew_id)
  for (const row of (inviteCrews ?? []) as { email: string; crew_id: string | null }[]) {
    if (row.crew_id || !crewOf.has(row.email.toLowerCase())) crewOf.set(row.email.toLowerCase(), row.crew_id)
  }
  for (const [email, row] of logins) row.crewId = crewOf.get(email) ?? null
  const crewLinkReady = !crewColError
  const loginList = [...logins.values()].sort((a, b) =>
    (a.full_name || a.email).localeCompare(b.full_name || b.email)
  )

  // Every login on the staff list, office and crew, for Sign-in phones.
  const { data: phoneRows, error: phoneReadError } = await supabase
    .from('admin_invites')
    .select('email, full_name, role, phone')
    .order('email')
    .limit(500)
  const phoneList = ((phoneRows ?? []) as { email: string; full_name: string | null; role: string; phone: string | null }[])
    .slice()
    .sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email))
  const phoneError = error && PHONE_ERRORS[error] ? PHONE_ERRORS[error] : null

  const crewList = (crews ?? []) as Crew[]
  const eventList = (events ?? []) as EventRow[]

  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Crews &amp; schedule</h1>
          <p>
            Each crew gets a calendar link. Subscribe to it once in Google,
            Apple or Outlook and it stays current — no app to install, nothing
            to log into.
          </p>
        </div>
      </div>

      {error ? (
        PHONE_ERRORS[error] ? null : <div className="adm-note adm-note-bad adm-mb">{ERRORS[error] ?? ERRORS.save}</div>
      ) : null}
      {saved ? <div className="adm-note adm-note-ok adm-mb">Crew name saved.</div> : null}
      {deleted ? (
        <div className="adm-note adm-mb">Crew deleted, along with its schedule entries.</div>
      ) : null}
      {rotated ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>New link issued.</strong> The old one has stopped working —
          anyone on that crew needs to subscribe again.
        </div>
      ) : null}

      <p className="adm-mb">
        <a className="adm-btn adm-btn-sm" href={back ? `/admin/schedule?week=${back}` : '/admin/schedule'}>
          See the week on the schedule board
        </a>
      </p>

      <h2 className="adm-mb" id="add">Put a crew on a job</h2>
      <form action={createCrewEvent} className="adm-card">
        {back ? <input type="hidden" name="back" value={back} /> : null}
        <label className="adm-field">
          <span className="adm-field-label">
            Crew <span className="adm-req">*</span>
          </span>
          <select name="crew_id" required defaultValue={crewList.some((c) => c.id === prefillCrew) ? prefillCrew : ''}>
            <option value="" disabled>
              Pick a crew
            </option>
            {crewList.map((crew) => (
              <option key={crew.id} value={crew.id}>
                {crew.name}
              </option>
            ))}
          </select>
        </label>

        <label className="adm-field">
          <span className="adm-field-label">
            What shows on the calendar <span className="adm-req">*</span>
            <span className="adm-field-hint">
              This is the line a crew member reads on their phone. Job name and
              scope beats a code.
            </span>
          </span>
          <input type="text" name="title" required placeholder="Tanner outparcel — pour truck court" />
        </label>

        <JobAndDates jobs={datedJobs} prefillDay={prefillDay ?? ''} />

        <div className="adm-grid adm-grid-2">
          <label className="adm-field" style={{ marginBottom: 0 }}>
            <span className="adm-field-label">Start time</span>
            <input type="time" name="start_time" />
          </label>
          <label className="adm-field" style={{ marginBottom: 0 }}>
            <span className="adm-field-label">End time</span>
            <input type="time" name="end_time" />
          </label>
        </div>
        {/* One hint for the pair. Hanging it off Start time alone pushed that
            input down a line and left End time sitting higher — Dave, Sep 9. */}
        <p className="adm-field-hint adm-mb">Leave both blank for an all-day entry.</p>

        <label className="adm-field">
          <span className="adm-field-label">Where</span>
          <input type="text" name="location" placeholder="2290 Strawn Rd, Winston GA" />
        </label>

        <label className="adm-field">
          <span className="adm-field-label">Notes</span>
          <textarea name="notes" />
        </label>

        <SubmitButton className="adm-btn adm-btn-primary adm-btn-block" pendingLabel="Saving…">
          Add to the schedule
        </SubmitButton>
      </form>

      <h2 className="adm-mt-lg adm-mb">Crews</h2>
      {crewList.length === 0 ? (
        <div className="adm-empty adm-mb">No crews yet. Add the first one below.</div>
      ) : (
        <div className="adm-stack">
          {crewList.map((crew) => {
            const feedUrl = `${origin}/api/crew-calendar/${crew.feed_token}.ics`
            const crewEvents = eventList.filter((event) => event.crew_id === crew.id)

            return (
              <div key={crew.id} className="adm-card">
                <CrewHeader id={crew.id} name={crew.name} upcoming={boardRuns(crewEvents).length} />

                <CopyField value={feedUrl} label="Calendar subscription link" />

                <details className="adm-mt">
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                    How to subscribe
                  </summary>
                  <div className="adm-small adm-muted adm-mt">
                    <p>
                      <strong>Google Calendar (on a computer):</strong> Other
                      calendars → + → From URL → paste → Add calendar. It shows
                      up on the phone afterwards.
                    </p>
                    <p className="adm-mt">
                      <strong>iPhone:</strong> Settings → Apps → Calendar →
                      Calendar Accounts → Add Account → Other → Add Subscribed
                      Calendar → paste.
                    </p>
                    <p className="adm-mt">
                      <strong>Outlook:</strong> Add calendar → Subscribe from
                      web → paste.
                    </p>
                    <p className="adm-mt">
                      Calendar apps refresh on their own schedule — Google can
                      take several hours to pick up a change. Anything urgent
                      still needs a phone call.
                    </p>
                  </div>
                </details>

                <h3 className="adm-mt-lg adm-mb">On the board</h3>
                {crewEvents.length === 0 ? (
                  <p className="adm-small adm-muted">Nothing scheduled.</p>
                ) : (
                  <div className="adm-stack">
                    {/* Back-to-back days as one card (Dave, Dec 17: "do them
                        consecutively, not each day being a card"). */}
                    {boardRuns(crewEvents).map(({ entry: event, ids, from, to, days }) => (
                      <div key={ids[0]} className="adm-row">
                        <div className="adm-row-title">
                          <span>{event.title}</span>
                          <span className="adm-badge">{days} {days === 1 ? 'day' : 'days'}</span>
                        </div>
                        <div className="adm-row-meta">
                          {formatDate(from)}
                          {to !== from ? ` → ${formatDate(to)}` : ''}
                          {event.start_time ? ` · ${clockLabel(event.start_time)}` : ' · all day'}
                          {event.end_time ? `–${clockLabel(event.end_time)}` : ''}
                        </div>
                        {event.location ? (
                          <div className="adm-row-meta">{event.location}</div>
                        ) : null}
                        <form action={deleteCrewEvent} className="adm-mt">
                          {ids.map((id) => (
                            <input key={id} type="hidden" name="id" value={id} />
                          ))}
                          <SubmitButton
                            className="adm-btn adm-btn-sm"
                            pendingLabel="Removing…"
                            confirm={
                              days > 1
                                ? `Remove all ${days} days of ${event.title} for ${crew.name}? To take off only some days, use Change dates on the job page.`
                                : undefined
                            }
                          >
                            {days > 1 ? `Remove all ${days} days` : 'Remove'}
                          </SubmitButton>
                        </form>
                      </div>
                    ))}
                  </div>
                )}

                <form action={rotateFeedToken} className="adm-mt">
                  <input type="hidden" name="id" value={crew.id} />
                  <SubmitButton className="adm-btn adm-btn-sm" pendingLabel="Issuing…">
                    Issue a new link
                  </SubmitButton>
                </form>
              </div>
            )
          })}
        </div>
      )}

      <h2 className="adm-mt-lg adm-mb">Add a crew</h2>
      <form action={createCrew} className="adm-card">
        <label className="adm-field">
          <span className="adm-field-label">
            Crew name <span className="adm-req">*</span>
          </span>
          <input type="text" name="name" required placeholder="Flatwork crew" />
        </label>
        <SubmitButton className="adm-btn adm-btn-block" pendingLabel="Adding…">
          Add crew
        </SubmitButton>
      </form>

      <h2 className="adm-mt-lg adm-mb" id="logins">Crew logins</h2>
      <p className="adm-small adm-muted adm-mb">
        A crew login sees only its own crew: that crew&rsquo;s jobs and days on
        the schedule (to look at only), the drawings for those jobs plus the
        shared files in Docs, and photo upload. It does not see other crews,
        the job board or any billing. Pick each login&rsquo;s crew below. They
        sign in at <strong>{origin}/admin/login</strong> with a code texted to
        the cell number you add here, or with a link sent to their email.
      </p>

      {loginNote === 'added' ? (
        <div className="adm-note adm-note-ok adm-mb">
          <strong>{loginWho || 'That email'} can sign in now.</strong> Send them
          the sign-in page: {origin}/admin/login
        </div>
      ) : null}
      {loginNote === 'crew' ? (
        <div className="adm-note adm-note-ok adm-mb">
          Saved. {loginWho || 'That login'} now sees only that crew&rsquo;s work.
        </div>
      ) : null}
      {!crewLinkReady ? (
        <div className="adm-note adm-note-warn adm-mb">
          Linking logins to a crew needs a one-time database update first. Until
          then a crew login sees an empty schedule.
        </div>
      ) : null}
      {loginNote === 'removed' ? (
        <div className="adm-note adm-mb">
          {loginWho || 'That login'} is removed and can no longer sign in.
        </div>
      ) : null}

      <div className="adm-card adm-mb">
        {loginList.length === 0 ? (
          <p className="adm-small adm-muted">No crew logins yet.</p>
        ) : (
          <div className="adm-stack">
            {loginList.map((login) => (
              <div key={login.email} className="adm-row">
                <div className="adm-row-title">
                  <span>{login.full_name || login.email}</span>
                  <span className="adm-badge">{login.signedIn ? 'Has signed in' : 'Not signed in yet'}</span>
                </div>
                {login.full_name ? <div className="adm-row-meta">{login.email}</div> : null}
                <form action={setLoginCrew} className="adm-mt adm-login-crew">
                  <input type="hidden" name="email" value={login.email} />
                  <label className="adm-field">
                    <span className="adm-field-label">Crew</span>
                    <select name="crew_id" defaultValue={login.crewId ?? ''}>
                      <option value="">Not linked (sees no jobs)</option>
                      {crewList.filter((c) => c.active || c.id === login.crewId).map((crew) => (
                        <option key={crew.id} value={crew.id}>
                          {crew.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <SubmitButton className="adm-btn adm-btn-sm" pendingLabel="Saving…">
                    Save crew
                  </SubmitButton>
                </form>
                <form action={removeCrewLogin} className="adm-mt">
                  <input type="hidden" name="email" value={login.email} />
                  <SubmitButton
                    className="adm-btn adm-btn-sm"
                    pendingLabel="Removing…"
                    confirm={`Remove the crew login for ${login.full_name || login.email}? They won't be able to sign in.`}
                  >
                    Remove login
                  </SubmitButton>
                </form>
              </div>
            ))}
          </div>
        )}
      </div>

      <form action={addCrewLogin} className="adm-card">
        <label className="adm-field">
          <span className="adm-field-label">
            Email <span className="adm-req">*</span>
          </span>
          <input type="email" name="email" required placeholder="name@example.com" autoComplete="off" />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Name</span>
          <input type="text" name="full_name" placeholder="Who it is" autoComplete="off" />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Crew</span>
          <select name="crew_id" defaultValue="">
            <option value="">Pick later</option>
            {crewList.filter((c) => c.active).map((crew) => (
              <option key={crew.id} value={crew.id}>
                {crew.name}
              </option>
            ))}
          </select>
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Cell phone (to sign in by text)</span>
          <input type="tel" name="phone" placeholder="(770) 555-1234" autoComplete="off" inputMode="tel" />
        </label>
        <SubmitButton className="adm-btn adm-btn-block" pendingLabel="Adding…">
          Add crew login
        </SubmitButton>
      </form>

      <h2 className="adm-mt-lg adm-mb" id="phones">Sign-in phones</h2>
      <p className="adm-small adm-muted adm-mb">
        Everyone signs in with a code texted to the cell number here. Someone
        with no number can still sign in with their email. Changing a number
        never changes anyone&apos;s access.
      </p>
      {phoneNote ? (
        <div className="adm-note adm-note-ok adm-mb">
          {phoneNote === 'saved' ? 'Number saved' : 'Number removed'} for {loginWho || 'that login'}.
        </div>
      ) : null}
      {phoneError ? (
        <div className="adm-note adm-note-bad adm-mb">
          {loginWho ? <strong>{loginWho}: </strong> : null}
          {phoneError}
        </div>
      ) : null}
      <div className="adm-card adm-mb">
        {phoneReadError ? (
          <p className="adm-small adm-muted">
            Sign-in phones need a one-time database update first. Until then,
            everyone signs in with their email.
          </p>
        ) : phoneList.length === 0 ? (
          <p className="adm-small adm-muted">No one is on the staff list yet.</p>
        ) : (
          <div className="adm-stack">
            {phoneList.map((row) => (
              <form key={row.email} action={setLoginPhone} className="adm-row adm-phone-row">
                <div className="adm-row-title">
                  <span>{row.full_name || row.email}</span>
                  <span className="adm-badge">{row.role === 'office' ? 'Office' : 'Crew'}</span>
                </div>
                {row.full_name ? <div className="adm-row-meta">{row.email}</div> : null}
                <input type="hidden" name="email" value={row.email} />
                <div className="adm-phone-edit">
                  <input
                    type="tel"
                    name="phone"
                    inputMode="tel"
                    autoComplete="off"
                    defaultValue={formatPhone(row.phone)}
                    placeholder="No number yet"
                    aria-label={`Cell phone for ${row.full_name || row.email}`}
                  />
                  <SubmitButton className="adm-btn adm-btn-sm" pendingLabel="Saving…">
                    Save
                  </SubmitButton>
                </div>
              </form>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
