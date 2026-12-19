import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { crewDayRecap, type RecapBooking } from '@/lib/admin/billing-days'
import { formatDate, formatDateTime, todayInGeorgia } from '@/lib/admin/format'
import { formatCents, splitContract } from '@/lib/admin/money'
import {
  CHANGE_ORDER_STATUS_LABELS,
  GOOGLE_STATUS_LABELS,
  JOB_COLUMNS,
  JOB_STATUS_LABELS,
  JOB_TYPE_LABELS,
  type ChangeOrder,
  type Job,
  type MediaItem,
  type SovLine,
} from '@/lib/admin/types'
import { createClient } from '@/lib/supabase/server'
import SovEditor from '../SovEditor'
import { jobDeleteCounts } from '@/lib/admin/job-delete'
import CrewDaysRecap from './CrewDaysRecap'
import DeleteJob from './DeleteJob'
import SubmitButton from '../../_components/SubmitButton'
import { purgeJobDrawings } from '../actions'
import JobDates from './JobDates'
import JobNotes from './JobNotes'
import { readScope } from '@/lib/admin/job-scope'
import { readAll } from '@/lib/admin/read-all'
import { jobSpans, lastWorkDay } from '@/lib/admin/job-ranges'
import { readRanges } from '@/lib/admin/job-ranges-server'

type Search = Record<string, string | string[] | undefined>

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default async function JobDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Search>
}) {
  const { id } = await params
  const search = await searchParams
  // Office only: crew logins don't see the job board or billing (Dave, Dec 17).
  const profile = await requireOffice()
  const supabase = await createClient()

  const { data: job } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('id', id)
    .maybeSingle<Job>()

  if (!job) notFound()

  const eightyTwenty = job.job_type === 'eighty_twenty'
  const split =
    eightyTwenty && job.contract_cents != null
      ? splitContract(job.contract_cents, job.crew_share_pct)
      : null

  const { data: crew } = job.crew_id
    ? await supabase.from('crews').select('name').eq('id', job.crew_id).maybeSingle<{ name: string }>()
    : { data: null }
  const crewLabel = crew?.name ?? (job.crew_id ? 'Crew assigned' : null)

  // Set by the save action: how the crew calendar came out of that save.
  const scheduled = Number(first(search.scheduled))
  const scheduleProblem = first(search.schedule)
  const movedCrews = first(search.moved)
  // Set by the date pencil when it could not save.
  const datesProblem = first(search.dates_error)
  // Set by the notes pencil when it could not save.
  const notesProblem = first(search.notes_error)
  // Set by Clear dates under the date pencil.
  const datesCleared = first(search.dates_cleared)
  // Set when the scope did not save (most likely: the scope column has not
  // been added to the database yet, see supabase/schema.sql).
  const scopeProblem = first(search.scope_error)
  const { scope } = await readScope(supabase, id)
  // More dates on the job (job_date_ranges, Dec 17).
  const { byJob: moreDates } = await readRanges(supabase, [id])
  const extras = moreDates.get(id) ?? []
  const rangeAdded = first(search.range_added)
  const rangeBooked = Number(first(search.range_booked))
  const rangeRemoved = first(search.range_removed)
  const rangeChanged = first(search.range_changed)
  const rangeProblem = first(search.range_error)

  // RLS already limits the field to their own rows, so these queries are safe
  // to run for both roles without a role branch.
  const [{ data: media }, { data: changeOrders }, { data: sovRows }, { data: bookings }, { data: crews }] = await Promise.all([
    supabase
      .from('media_items')
      .select('id, job_label, captured_on, media_type, google_status, scope, created_at')
      .eq('job_id', id)
      .order('created_at', { ascending: false })
      .limit(10),
    supabase
      .from('change_orders')
      .select('id, job_label, description, status, raised_by_name, created_at')
      .eq('job_id', id)
      .order('created_at', { ascending: false })
      .limit(10),
    eightyTwenty
      ? supabase
          .from('sov_lines')
          .select(
            'id, job_id, sort, item_no, description, scheduled_value_cents, previous_completed_cents, this_period_cents, stored_cents, retainage_pct'
          )
          .eq('job_id', id)
          .order('sort')
          .limit(200)
      : Promise.resolve({ data: [] as SovLine[] }),
    // Every crew booking on the job, for the billing-day recap.
    readAll<RecapBooking>((from, to) =>
      supabase
        .from('crew_events')
        .select('crew_id, starts_on, ends_on')
        .eq('job_id', id)
        .order('starts_on')
        .order('id')
        .range(from, to)
    ),
    supabase.from('crews').select('id, name').limit(200),
  ])
  const sovLines = (sovRows ?? []) as SovLine[]
  const deleteCounts = profile.role === 'office' ? await jobDeleteCounts(supabase, id) : null
  const deleteProblem = first(search.delete_error)
  // Set by the crew forms in "Crew days on this job".
  const crewSaved = first(search.crew_saved)
  const crewProblem = first(search.crew_error)
  const added = Number(first(search.added))
  const today = todayInGeorgia()
  const recap = crewDayRecap(
    (bookings ?? []) as RecapBooking[],
    new Map(((crews ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name])),
    today
  )
  // Which crews are on each stretch of the job's days, for the DATES list.
  const nameOf = new Map(((crews ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]))
  const spanCrews: Record<string, string[]> = {}
  for (const span of jobSpans(job, extras)) {
    const names = new Set<string>()
    for (const b of (bookings ?? []) as RecapBooking[]) {
      const last = b.ends_on && b.ends_on >= b.starts_on ? b.ends_on : b.starts_on
      if (b.starts_on <= span.end && last >= span.start) names.add(nameOf.get(b.crew_id) ?? 'Crew')
    }
    spanCrews[span.start] = [...names].sort()
  }
  // Crews on the job (booked days, plus the Crew line), for "Add more dates".
  const crewCount = new Set([
    ...((bookings ?? []) as { crew_id: string }[]).map((b) => b.crew_id),
    ...(job.crew_id ? [job.crew_id] : []),
  ]).size

  // A finished job's drawings (Dave, Dec 17): offered for deleting, never
  // deleted without the button. Needs documents.job_id (Dec 17 database
  // update); until then no drawing belongs to a job.
  const { count: drawingCount, error: drawingError } = job.status === 'complete'
    ? await supabase.from('documents').select('id', { count: 'exact', head: true }).eq('job_id', id)
    : { count: 0, error: null }
  const drawingsLeft = drawingError ? 0 : drawingCount ?? 0
  const purged = first(search.purged)
  const purgeProblem = first(search.purge_error)

  const location = [job.address, job.city, job.county && `${job.county} County`]
    .filter(Boolean)
    .join(', ')

  return (
    <>
      <div className="adm-page-head">
        <div>
          <p className="adm-small adm-muted">
            <Link href="/admin/jobs">← All jobs</Link>
          </p>
          <h1>{job.name}</h1>
          <p>
            <span className="adm-badge">{JOB_STATUS_LABELS[job.status]}</span>
          </p>
        </div>
        {profile.role === 'office' ? (
          <div className="adm-btn-row">
            <Link href={`/admin/jobs/${job.id}/edit`} className="adm-btn adm-btn-sm">
              Edit
            </Link>
            {deleteCounts ? (
              <DeleteJob jobId={job.id} jobName={job.name} counts={deleteCounts} className="adm-btn adm-btn-sm adm-btn-delete" />
            ) : null}
          </div>
        ) : null}
      </div>

      {deleteProblem ? (
        <div className="adm-note adm-note-bad adm-mb">
          <strong>The job was not deleted.</strong> Something went wrong. Try again; if it keeps failing, tell Creative Cowboys.
        </div>
      ) : null}

      {Number.isFinite(scheduled) && first(search.scheduled) !== undefined ? (
        <div className={`adm-note ${scheduled > 0 ? 'adm-note-ok' : 'adm-note-warn'} adm-mb`}>
          {scheduled > 0 ? (
            <>
              <strong>{crewLabel ?? 'The crew'}</strong> is on the calendar for{' '}
              {scheduled} {scheduled === 1 ? 'day' : 'days'}.
            </>
          ) : (
            <>Nothing went on the calendar for those dates.</>
          )}
        </div>
      ) : null}
      {movedCrews !== undefined ? (
        <div className="adm-note adm-note-ok adm-mb">
          <strong>Dates saved.</strong>{' '}
          {Number(movedCrews) > 0
            ? `${movedCrews === '1' ? 'The crew' : `${movedCrews} crews`} on this job moved with the new dates.`
            : 'The crews on this job already fit the new dates, so nothing on the calendar had to change.'}
        </div>
      ) : null}
      {scheduleProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>The job&apos;s dates saved, but the crews&apos; days on the calendar did not change.</strong>{' '}
          {scheduleProblem === 'too-long'
            ? 'That is more than three years of days — check the finish date.'
            : 'Put the crew on the schedule from the Crews page, or edit the job and save again.'}
        </div>
      ) : null}

      {scopeProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>The scope did not save.</strong> The database needs a one-time update for
          scope before it can keep it. Everything else on the job saved.
        </div>
      ) : null}

      {datesCleared ? (
        <div className={`adm-note ${datesCleared === 'yes' ? 'adm-note-ok' : 'adm-note-warn'} adm-mb`}>
          <strong>Dates cleared.</strong> The job stays on the job board and is off the calendar.
          {datesCleared === 'yes'
            ? ' Crew days already worked are kept for billing.'
            : ' Some crew days from today on did not come off. Remove them on the Crews page.'}
        </div>
      ) : null}

            {notesProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>The notes did not save.</strong> Try the pencil again.
        </div>
      ) : null}

      {daysNote((key) => first(search[key]))}
      {rangeChanged ? (
        <div className="adm-note adm-note-ok adm-mb">
          <strong>Dates changed.</strong> The crews on those dates moved with them.
        </div>
      ) : null}
      {rangeAdded ? (
        <div className="adm-note adm-note-ok adm-mb">
          <strong>Dates added.</strong>{' '}
          {rangeBooked > 0
            ? `The crews on this job are booked for ${rangeBooked} more crew-day${rangeBooked === 1 ? '' : 's'}.`
            : 'No crew days were added.'}{' '}
          The days in between stay off the calendar.
        </div>
      ) : null}
      {purged !== undefined ? (
        <div className="adm-note adm-note-ok adm-mb">
          {Number(purged) > 0
            ? `${purged} ${Number(purged) === 1 ? 'drawing' : 'drawings'} deleted. The notes and crew days are kept.`
            : 'There were no drawings filed under this job.'}
        </div>
      ) : null}
      {purgeProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          {purgeProblem === 'not-complete'
            ? 'Drawings can only be cleared once the job is marked Complete.'
            : 'The drawings did not delete. Try again; if it keeps failing, tell Creative Cowboys.'}
        </div>
      ) : null}
      {job.status === 'complete' && drawingsLeft > 0 ? (
        <div className="adm-note adm-note-warn adm-mb adm-purge">
          <span>
            <strong>This job is complete.</strong> It still has {drawingsLeft}{' '}
            {drawingsLeft === 1 ? 'drawing' : 'drawings'} in Docs. Deleting them keeps the notes, crew days and photos.
          </span>
          <form action={purgeJobDrawings}>
            <input type="hidden" name="id" value={job.id} />
            <SubmitButton
              className="adm-btn adm-btn-sm"
              pendingLabel="Deleting…"
              confirm={`Delete ${drawingsLeft} ${drawingsLeft === 1 ? 'drawing' : 'drawings'} for ${job.name}? This can't be undone.`}
            >
              {`Delete ${drawingsLeft} ${drawingsLeft === 1 ? 'drawing' : 'drawings'}`}
            </SubmitButton>
          </form>
        </div>
      ) : null}
      {rangeRemoved ? (
        <div className="adm-note adm-note-ok adm-mb">
          <strong>Dates removed.</strong> Crew days in them from today on came off; days already worked stay for billing.
        </div>
      ) : null}
      {rangeProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          {rangeProblem === 'db' ? (
            <>
              <strong>The dates did not save.</strong> The database needs a one-time update before a job can have more
              dates.
            </>
          ) : rangeProblem === 'book' ? (
            <>
              <strong>The dates were added, but the crews did not all get booked.</strong> Add them with Add another
              crew below.
            </>
          ) : rangeProblem === 'trim' ? (
            <>
              <strong>The dates were removed, but some crew days in them did not come off.</strong> Remove them on the
              Crews page.
            </>
          ) : (
            <>
              <strong>The dates did not save.</strong>{' '}
              {rangeProblem === 'order'
                ? 'The finish was before the start.'
                : rangeProblem === 'missing'
                  ? 'Pick a start date.'
                  : rangeProblem === 'too-long'
                    ? 'That is more than three years of days.'
                    : 'Try again.'}
            </>
          )}
        </div>
      ) : null}

      {datesProblem ? (
        <div className="adm-note adm-note-warn adm-mb">
          <strong>The dates did not change.</strong>{' '}
          {datesProblem === 'order'
            ? 'The finish was before the start.'
            : datesProblem === 'missing'
              ? 'Pick both a start and a finish.'
              : 'Something went wrong saving them. Try the pencil again.'}
        </div>
      ) : null}

      <div className="adm-stack adm-mb">
        <Link
          href={`/admin/upload?job=${job.id}`}
          className="adm-btn adm-btn-primary adm-btn-block"
        >
          Upload photos or video for this job
        </Link>
        <Link
          href={`/admin/change-orders/new?job=${job.id}`}
          className="adm-btn adm-btn-block"
        >
          Flag a change on this job
        </Link>
      </div>

      <div className="adm-card">
        <dl className="adm-dl">
          <div>
            <dt>Contractor / client</dt>
            <dd>{job.client_name || '—'}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>
              {location ? (
                <a
                  href={`https://maps.google.com/?q=${encodeURIComponent(location)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {location}
                </a>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd>
              <JobDates
                // New dates after a save remount it, so the editor closes.
                key={`${job.start_date}|${job.end_date}|${datesProblem ?? ''}|${extras.map((r) => `${r.id}:${r.starts_on}:${r.ends_on}`).join(',')}`}
                jobId={job.id}
                start={job.start_date}
                end={job.end_date}
                hasCrew={Boolean(job.crew_id)}
                crewCount={crewCount}
                extras={extras}
                canEdit={profile.role === 'office'}
                jobName={job.name}
                crews={((crews ?? []) as { id: string; name: string }[]).map(({ id, name }) => ({ id, name }))}
                spanCrews={spanCrews}
                today={today}
              />
            </dd>
          </div>
          <div>
            <dt>Crew</dt>
            <dd>{crewLabel ?? '—'}</dd>
          </div>
          <div>
            <dt>Billing</dt>
            <dd>
              {JOB_TYPE_LABELS[job.job_type]}
              {eightyTwenty ? (
                job.contract_cents != null && split ? (
                  <>
                    {' '}· {formatCents(job.contract_cents)} contract · crew {formatCents(split.crew)} (
                    {job.crew_share_pct}%) · Sconyers {formatCents(split.sconyers)}
                  </>
                ) : (
                  ' · no contract amount yet'
                )
              ) : job.day_rate_cents != null ? (
                <>
                  {' '}· {formatCents(job.day_rate_cents)}/day
                  {job.days_bid != null
                    ? ` · ${job.days_bid} ${job.days_bid === 1 ? 'day' : 'days'} bid · ${formatCents(job.day_rate_cents * job.days_bid)} bid total`
                    : ' · no days bid yet'}
                </>
              ) : (
                ' · no day rate yet'
              )}
            </dd>
          </div>
          <div id="scope">
            <dt>Scope</dt>
            <dd>
              <JobNotes jobId={job.id} notes={scope} canEdit={profile.role === 'office'} field="scope" />
            </dd>
          </div>
          <div id="notes">
            <dt>Notes</dt>
            <dd>
              <JobNotes jobId={job.id} notes={job.notes} canEdit={profile.role === 'office'} />
            </dd>
          </div>
        </dl>
      </div>

      {crewSaved ? (
        <div className="adm-note adm-note-ok adm-mt-lg">
          {Number.isFinite(added) && first(search.added) !== undefined ? (
            added > 0 ? (
              <>
                <strong>{crewSaved}</strong> is on this job for {added} more {added === 1 ? 'day' : 'days'}.
              </>
            ) : (
              <>
                <strong>{crewSaved}</strong> already had every one of those days.
              </>
            )
          ) : (
            <>
              <strong>{crewSaved}</strong>&apos;s dates on this job are saved.
            </>
          )}
        </div>
      ) : null}
      {crewProblem ? (
        <div className="adm-note adm-note-warn adm-mt-lg">
          <strong>The crew did not change.</strong>{' '}
          {crewProblem === 'order'
            ? 'The finish was before the start.'
            : crewProblem === 'missing'
              ? 'Pick both a start and a finish.'
              : crewProblem === 'crew'
                ? 'Pick a crew.'
                : crewProblem === 'too-long'
                  ? 'That is more than three years of days. Check the finish date.'
                  : crewProblem === 'trim'
                    ? 'The new days went on, but the days outside the dates did not come off. Try again.'
                    : 'Something went wrong saving it. Try again.'}
        </div>
      ) : null}

      <CrewDaysRecap
        recap={recap}
        today={today}
        canEdit={profile.role === 'office'}
        jobId={job.id}
        jobStart={job.start_date}
        jobEnd={lastWorkDay(job, extras)}
        crews={((crews ?? []) as { id: string; name: string }[]).slice().sort((a, b) => a.name.localeCompare(b.name))}
      />

      {eightyTwenty ? (
        <>
          <h2 className="adm-mt-lg adm-mb">Schedule of Values</h2>
          <p className="adm-small adm-mb">
            {profile.role === 'office'
              ? 'One line per item on the SOV. Total completed, % and balance work themselves out; the home page reads the % off this table.'
              : 'Where the job stands on the Schedule of Values. The office keeps this up to date.'}
          </p>
          <SovEditor jobId={job.id} lines={sovLines} canEdit={profile.role === 'office'} />
        </>
      ) : null}

      <h2 className="adm-mt-lg adm-mb">Recent media</h2>
      <p className="adm-small adm-mb">
        <Link href={`/admin/media?job=${encodeURIComponent(job.name)}`}>
          Everything on file for this job →
        </Link>
      </p>
      {(media ?? []).length === 0 ? (
        <div className="adm-empty">Nothing uploaded against this job yet.</div>
      ) : (
        <div className="adm-stack">
          {(media as Pick<
            MediaItem,
            'id' | 'captured_on' | 'media_type' | 'google_status' | 'scope'
          >[]).map((item) => (
            <div key={item.id} className="adm-row">
              <div className="adm-row-title">
                <span>
                  {item.media_type === 'video' ? 'Video' : 'Photo'}
                  {item.scope ? ` — ${item.scope}` : ''}
                </span>
                <span
                  className={
                    item.google_status === 'posted'
                      ? 'adm-badge adm-badge-ok'
                      : item.google_status === 'queued'
                        ? 'adm-badge adm-badge-warn'
                        : 'adm-badge'
                  }
                >
                  {GOOGLE_STATUS_LABELS[item.google_status]}
                </span>
              </div>
              <div className="adm-row-meta">Taken {formatDate(item.captured_on)}</div>
            </div>
          ))}
        </div>
      )}

      <h2 className="adm-mt-lg adm-mb">Changes flagged from the field</h2>
      {(changeOrders ?? []).length === 0 ? (
        <div className="adm-empty">Nothing flagged on this job.</div>
      ) : (
        <div className="adm-stack">
          {(changeOrders as Pick<
            ChangeOrder,
            'id' | 'description' | 'status' | 'raised_by_name' | 'created_at'
          >[]).map((order) => (
            <Link
              key={order.id}
              href={`/admin/change-orders/${order.id}`}
              className="adm-row"
            >
              <div className="adm-row-title">
                <span>{order.description.slice(0, 70)}</span>
                <span className="adm-badge">
                  {CHANGE_ORDER_STATUS_LABELS[order.status]}
                </span>
              </div>
              <div className="adm-row-meta">
                {order.raised_by_name || 'Someone'} · {formatDateTime(order.created_at)}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}

/** The line after "Schedule days" saves (Dec 18). */
function daysNote(get: (key: string) => string | undefined) {
  const added = get('days_added')
  const moved = get('days_moved')
  const problem = get('days_error')
  if (problem) {
    const text =
      problem === 'order'
        ? 'The finish was before the start.'
        : problem === 'missing'
          ? 'Pick a start date.'
          : problem === 'too-long'
            ? 'That is more than three years of days.'
            : problem === 'ranges-db'
              ? 'Adding more dates to a job needs a one-time database update first. Ask Creative Cowboys for it.'
              : problem === 'crew-move'
                ? 'The dates saved, but the crews’ days did not all change. Use Change dates on each crew below.'
                : 'Try again.'
    return (
      <div className="adm-note adm-note-warn adm-mb">
        <strong>The days did not save.</strong> {text}
      </div>
    )
  }
  if (added) {
    const n = Number(get('crew_days') ?? 0)
    return (
      <div className="adm-note adm-note-ok adm-mb">
        <strong>Days added.</strong> The job keeps its other dates.
        {n > 0 ? ` ${n} crew day${n === 1 ? '' : 's'} booked.` : ' No crew was booked on them; pick a crew next time to book one.'}
      </div>
    )
  }
  if (moved) {
    return (
      <div className="adm-note adm-note-ok adm-mb">
        <strong>Job moved to the new dates.</strong> Its crews moved with it.
      </div>
    )
  }
  return null
}
