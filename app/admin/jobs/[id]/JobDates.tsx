'use client'

import { useState } from 'react'
import Icon from '../../_components/Icons'
import SubmitButton from '../../_components/SubmitButton'
import { formatDate } from '@/lib/admin/format'
import { shiftDays, spanDates } from '@/lib/admin/span'
import { addJobRange, clearJobDates, removeJobRange, updateJobDates, updateJobRange } from '../actions'

/**
 * The DATES row on the job page, with a pencil beside it (Dave, Dec 17: "a
 * quick way to extend or shorten the date range of the crew"). The pencil
 * opens start / finish fields right in the row, plus −1 / +1 day
 * buttons on the finish for the common case. Saving moves the crew's booked
 * days with the job (see updateJobDates).
 *
 * Under it, the job's extra stretches of dates and "+ Add more dates" (Dave,
 * Dec 17: "we need the option to add more days like if they took a break for
 * a couple weeks. Then come back to the job. then the ability to keep adding
 * dates"). A start with no finish shows, and counts, as one day.
 */
export default function JobDates({
  jobId,
  start,
  end,
  hasCrew,
  crewCount = hasCrew ? 1 : 0,
  extras = [],
  canEdit,
}: {
  jobId: string
  start: string | null
  end: string | null
  hasCrew: boolean
  /** crews booked on the job, for "also book the crews" on added dates */
  crewCount?: number
  /** extra stretches of dates (job_date_ranges) */
  extras?: { id: string; starts_on: string; ends_on: string | null }[]
  canEdit: boolean
}) {
  const [editing, setEditing] = useState(false)
  // Dec 18: Josh put a second stretch into the pencil, which replaced the
  // first. The pencil now says it replaces, with a way over to adding instead.
  const [adding, setAdding] = useState(false)
  const [from, setFrom] = useState(start ?? '')
  const [to, setTo] = useState(end ?? start ?? '')

  const label = spanLabel(start, end)

  if (!editing) {
    return (
      <>
      <span className="adm-dates-view">
        <span>{label}</span>
        {canEdit ? (
          <button
            type="button"
            className="adm-tool-btn adm-dates-pencil"
            title="Change these dates"
            aria-label="Change these dates"
            onClick={() => {
              setFrom(start ?? '')
              setTo(end ?? start ?? '')
              setEditing(true)
            }}
          >
            <Icon name="pencil" size={18} />
          </button>
        ) : null}
      </span>
      {extras.length ? (
        <ul className="adm-dates-more">
          {extras.map((r) => (
            <li key={r.id}>
              <span>
                <span className="adm-muted">then </span>
                {spanLabel(r.starts_on, r.ends_on)}
              </span>
              {canEdit ? <EditRange jobId={jobId} range={r} /> : null}
              {canEdit ? (
                <form action={removeJobRange} className="adm-dates-more-remove">
                  <input type="hidden" name="id" value={jobId} />
                  <input type="hidden" name="range_id" value={r.id} />
                  <SubmitButton
                    className="adm-btn adm-btn-sm"
                    pendingLabel="Removing…"
                    confirm="Remove these dates from the job? Crew days in them from today on come off the calendar too. Days already worked stay for billing."
                  >
                    Remove
                  </SubmitButton>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit && start ? (
        <AddMoreDates
          key={adding ? 'open' : 'closed'}
          open={adding}
          jobId={jobId}
          crewCount={crewCount}
          after={lastEnd(start, end, extras)}
        />
      ) : null}
      </>
    )
  }

  const bad = Boolean(from && to && to < from)
  const days = from && to && !bad ? spanDates(from, to).length : 0
  const bump = (n: number) => {
    const base = to || from
    if (base) setTo(shiftDays(base, n))
  }

  return (
    <>
    <form
      action={updateJobDates}
      className="adm-dates-edit"
      onKeyDown={(event) => event.key === 'Escape' && setEditing(false)}
      onSubmit={(event) => {
        // Nothing changed: just close, no save and no calendar rebuild.
        if (from === start && to === end) {
          event.preventDefault()
          setEditing(false)
        }
      }}
    >
      <input type="hidden" name="id" value={jobId} />
      {start ? (
        <div className="adm-dates-replace-note">
          <span>
            <strong>This replaces the job&apos;s dates.</strong> Coming back after a break? Add the new days instead.
          </span>
          <button
            type="button"
            className="adm-btn adm-btn-sm"
            onClick={() => {
              setEditing(false)
              setAdding(true)
            }}
          >
            + Add more dates instead
          </button>
        </div>
      ) : null}
      <div className="adm-dates-fields">
        <label className="adm-field">
          <span className="adm-field-label">Starts</span>
          <input
            type="date"
            name="start_date"
            required
            value={from}
            autoFocus
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Finishes</span>
          <input
            type="date"
            name="end_date"
            required
            value={to}
            min={from || undefined}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
      </div>
      <div className="adm-dates-bump" role="group" aria-label="Move the finish">
        <span className="adm-small adm-muted">Finish</span>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => bump(-1)} disabled={!to || to <= from}>
          −1 day
        </button>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => bump(1)} disabled={!to && !from}>
          +1 day
        </button>
      </div>
      <p className={`adm-sched-sum ${bad ? 'adm-sched-sum-bad' : ''}`}>
        {bad
          ? 'The finish is before the start.'
          : days > 0
            ? `${days} ${days === 1 ? 'day' : 'days'}, weekends included${crewCount > 1 ? ', and the crews on it move with it' : hasCrew || crewCount === 1 ? ', and the crew moves with it' : ''}.`
            : 'Pick a start and a finish.'}
      </p>
      <div className="adm-dates-actions">
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          Replace dates
        </SubmitButton>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
    </form>
    {start || end ? (
      // Clear dates (Dave, Dec 17): the job stays on the job board but comes
      // off the calendar. Its own form, so the date fields' "required" don't block it.
      <form action={clearJobDates} className="adm-dates-clear">
        <input type="hidden" name="id" value={jobId} />
        <SubmitButton
          className="adm-btn adm-btn-sm"
          pendingLabel="Clearing…"
          confirm="Clear this job's dates? It stays on the job board but comes off the calendar. Any crew days booked on it from today on are removed; days already worked stay for billing."
        >
          Clear dates (keep the job, take it off the calendar)
        </SubmitButton>
      </form>
    ) : null}
    </>
  )
}

/** "Dec 16 → Dec 19", or one date for a one-day stretch (no finish, or the same day). */
function spanLabel(start: string | null, end: string | null) {
  if (!start) return formatDate(end)
  if (!end || end <= start) return `${formatDate(start)} (one day)`
  return `${formatDate(start)} → ${formatDate(end)}`
}

/** The last day of work so far, so new dates start after it. */
function lastEnd(start: string, end: string | null, extras: { starts_on: string; ends_on: string | null }[]) {
  let last = end && end >= start ? end : start
  for (const r of extras) {
    const e = r.ends_on && r.ends_on >= r.starts_on ? r.ends_on : r.starts_on
    if (e > last) last = e
  }
  return last
}

/** The pencil on one later stretch: change its start / finish (Dec 18). */
function EditRange({ jobId, range }: { jobId: string; range: { id: string; starts_on: string; ends_on: string | null } }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(range.starts_on)
  const [to, setTo] = useState(range.ends_on ?? range.starts_on)
  if (!open) {
    return (
      <button
        type="button"
        className="adm-tool-btn adm-dates-pencil"
        title="Change these dates"
        aria-label="Change these dates"
        onClick={() => setOpen(true)}
      >
        <Icon name="pencil" size={16} />
      </button>
    )
  }
  const bad = Boolean(from && to && to < from)
  return (
    <form action={updateJobRange} className="adm-dates-edit">
      <input type="hidden" name="id" value={jobId} />
      <input type="hidden" name="range_id" value={range.id} />
      <div className="adm-dates-fields">
        <label className="adm-field">
          <span className="adm-field-label">Starts</span>
          <input type="date" name="start" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Finishes</span>
          <input type="date" name="end" required value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <p className={`adm-sched-sum ${bad ? 'adm-sched-sum-bad' : ''}`}>
        {bad ? 'The finish is before the start.' : 'The crews on these dates move with them.'}
      </p>
      <div className="adm-dates-actions">
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          Save dates
        </SubmitButton>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** "+ Add more dates": one more stretch of work after a break. */
function AddMoreDates({
  jobId,
  crewCount,
  after,
  open = false,
}: {
  jobId: string
  crewCount: number
  after: string
  open?: boolean
}) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const bad = Boolean(from && to && to < from)
  const days = from && !bad ? spanDates(from, to || from).length : 0
  return (
    <details className="adm-dates-add" open={open}>
      <summary>+ Add more dates (after a break)</summary>
      <form action={addJobRange} className="adm-dates-edit">
        <input type="hidden" name="id" value={jobId} />
        <div className="adm-dates-fields">
          <label className="adm-field">
            <span className="adm-field-label">Starts</span>
            <input
              type="date"
              name="start"
              required
              value={from}
              min={shiftDays(after, 1)}
              autoFocus={open}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Finishes (empty = one day)</span>
            <input
              type="date"
              name="end"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
        </div>
        {crewCount > 0 ? (
          <label className="adm-check">
            <input type="checkbox" name="book_crews" defaultChecked />{' '}
            <span>
              Also book {crewCount === 1 ? 'the crew' : `the ${crewCount} crews`} on this job for these days
            </span>
          </label>
        ) : null}
        <p className={`adm-sched-sum ${bad ? 'adm-sched-sum-bad' : ''}`}>
          {bad
            ? 'The finish is before the start.'
            : days > 0
              ? `${days} more ${days === 1 ? 'day' : 'days'}, weekends included. The days in between stay off the calendar.`
              : 'Pick when the work starts again.'}
        </p>
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Adding…">
          Add dates
        </SubmitButton>
      </form>
    </details>
  )
}
