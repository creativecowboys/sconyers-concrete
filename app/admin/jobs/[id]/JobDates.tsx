'use client'

import { useState } from 'react'
import Icon from '../../_components/Icons'
import SubmitButton from '../../_components/SubmitButton'
import { shiftDays, spanDates } from '@/lib/admin/span'
import { clearJobDates, removeJobRange, updateJobDates, updateJobRange } from '../actions'
import ScheduleDays from '../ScheduleDays'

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
  jobName = 'this job',
  crews = [],
  spanCrews = {},
  today,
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
  jobName?: string
  /** active crews, for Schedule days */
  crews?: { id: string; name: string }[]
  /** crew names on each stretch, keyed by the stretch's first day */
  spanCrews?: Record<string, string[]>
  today: string
}) {
  const [editing, setEditing] = useState(false)
  // Dec 18: Josh put a second stretch into the pencil, which replaced the
  // first. The pencil now says it replaces, with a way over to adding instead.
  const [adding, setAdding] = useState(false)
  const [from, setFrom] = useState(start ?? '')
  const [to, setTo] = useState(end ?? start ?? '')


  if (!editing) {
    const thisYear = today.slice(0, 4)
    const meta = (from: string, to: string | null) => {
      const last = to && to >= from ? to : from
      const n = spanDates(from, last).length
      // Dates and day count only (Dave, Dec 18: "we don't need the crew name
      // in the date, it just clutters it up").
      return `${n} ${n === 1 ? 'day' : 'days'}`
    }
    // Dec 18 (Dave: "lets take this giant button out. how can we work the days
    // section here?"): one compact line per stretch of days, each with its own
    // pencil, and a small "+ Add days" under the list.
    return (
      <>
      {start || end ? (
        <ul className="adm-stretches">
          <li>
            <span className="adm-stretch-dates">{shortLabel(start, end, thisYear)}</span>
            <span className="adm-stretch-meta">{meta((start ?? end) as string, end)}</span>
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
                <Icon name="pencil" size={16} />
              </button>
            ) : null}
          </li>
          {extras.map((r) => (
            <li key={r.id}>
              <span className="adm-stretch-dates">{shortLabel(r.starts_on, r.ends_on, thisYear)}</span>
              <span className="adm-stretch-meta">{meta(r.starts_on, r.ends_on)}</span>
              {canEdit ? <EditRange jobId={jobId} range={r} /> : null}
              {canEdit ? (
                <form action={removeJobRange} className="adm-dates-more-remove">
                  <input type="hidden" name="id" value={jobId} />
                  <input type="hidden" name="range_id" value={r.id} />
                  <SubmitButton
                    className="adm-linkbtn adm-linkbtn-muted"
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
      ) : (
        <span className="adm-muted">No dates yet</span>
      )}
      {canEdit ? (
        <ScheduleDays
          key={adding ? 'open' : 'closed'}
          open={adding}
          jobId={jobId}
          jobName={jobName}
          hasDates={Boolean(start || end)}
          crews={crews}
          today={today}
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
            <strong>This replaces the job&apos;s dates.</strong> Coming back after a break? Use Schedule days to add them.
          </span>
          <button
            type="button"
            className="adm-btn adm-btn-sm"
            onClick={() => {
              setEditing(false)
              setAdding(true)
            }}
          >
            + Schedule days instead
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 21 – Dec 22", with the year only when it isn't this year. */
function shortLabel(start: string | null, end: string | null, thisYear: string) {
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-')
    return `${MONTHS[Number(m) - 1]} ${Number(d)}${y === thisYear ? '' : `, ${y}`}`
  }
  const from = start ?? end
  if (!from) return '—'
  return end && end > from ? `${day(from)} – ${day(end)}` : day(from)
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

