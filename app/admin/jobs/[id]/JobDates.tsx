'use client'

import { useState } from 'react'
import Icon from '../../_components/Icons'
import SubmitButton from '../../_components/SubmitButton'
import { formatDate } from '@/lib/admin/format'
import { shiftDays, spanDates } from '@/lib/admin/span'
import { clearJobDates, updateJobDates } from '../actions'

/**
 * The DATES row on the job page, with a pencil beside it (Dave, Dec 17: "a
 * quick way to extend or shorten the date range of the crew"). The pencil
 * opens start / finish fields right in the row, plus −1 / +1 day
 * buttons on the finish for the common case. Saving moves the crew's booked
 * days with the job (see updateJobDates).
 */
export default function JobDates({
  jobId,
  start,
  end,
  hasCrew,
  canEdit,
}: {
  jobId: string
  start: string | null
  end: string | null
  hasCrew: boolean
  canEdit: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [from, setFrom] = useState(start ?? '')
  const [to, setTo] = useState(end ?? start ?? '')

  const label = `${formatDate(start)} → ${formatDate(end)}`

  if (!editing) {
    return (
      <span className="adm-dates-view">
        <span>{label}</span>
        {canEdit ? (
          <button
            type="button"
            className="adm-tool-btn adm-dates-pencil"
            title="Change dates"
            aria-label="Change the job dates"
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
            ? `${days} ${days === 1 ? 'day' : 'days'}, weekends included${hasCrew ? ', and the crew moves with it' : ''}.`
            : 'Pick a start and a finish.'}
      </p>
      <div className="adm-dates-actions">
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          Save dates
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
