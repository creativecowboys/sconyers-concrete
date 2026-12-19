'use client'

import { useState } from 'react'
import SubmitButton from '../_components/SubmitButton'
import { spanDates } from '@/lib/admin/span'
import { scheduleJobDays } from './actions'

/**
 * "+ Schedule days" on the job page and on each job board card (Dave, Dec 18:
 * "Can you also do this on the job card? On the job page?"). Works like the
 * calendar's Schedule a job: on a job that already has dates, the days are
 * added as one more stretch unless "Move the job" is picked, and the crew
 * picked gets them. "No crew yet" puts the days on the calendar with no crew
 * (Dave, Dec 18: "They need to be able to have a job go on the calendar
 * without a crew.").
 */
export default function ScheduleDays({
  jobId,
  jobName,
  hasDates,
  crews,
  from = 'page',
  open = false,
  today,
}: {
  jobId: string
  jobName: string
  hasDates: boolean
  crews: { id: string; name: string }[]
  from?: 'page' | 'board'
  open?: boolean
  today: string
}) {
  // A plain button rather than <details>, and its own class name: the first
  // version reused "adm-sched-days", which the schedule board hides on wide
  // screens, so the button never showed on a computer (Dec 18).
  const [shown, setShown] = useState(open)
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState('')
  const bad = Boolean(start && end && end < start)
  const days = start && !bad ? spanDates(start, end || start).length : 0
  // Always adds (Dave, Dec 18: moving the dates is done with the pencil).
  const adding = hasDates

  return (
    <div className={from === 'board' ? 'adm-schedule-days adm-schedule-days-board' : 'adm-schedule-days'}>
      <button
        type="button"
        className="adm-linkbtn"
        aria-expanded={shown}
        onClick={() => setShown((v) => !v)}
      >
        {shown ? 'Close' : hasDates ? '+ Add days' : '+ Add dates'}
      </button>
      {shown ? (
      <form action={scheduleJobDays} className={from === 'board' ? 'adm-jobcard-quick-form' : 'adm-dates-edit'}>
        <input type="hidden" name="id" value={jobId} />
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="job_action" value="add" />
        <div className="adm-dates-fields">
          <label className="adm-field">
            <span className="adm-field-label">Starts</span>
            <input type="date" name="start" required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Finishes (empty = one day)</span>
            <input type="date" name="end" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        {crews.length ? (
          <label className="adm-field">
            <span className="adm-field-label">Crew</span>
            <select name="crew_id" defaultValue="" aria-label={`Crew for ${jobName}`}>
              <option value="">{adding ? 'No crew yet' : 'Keep the crews it has'}</option>
              {adding ? <option value="all">Every crew already on this job</option> : null}
              {crews.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <p className={`adm-sched-sum ${bad ? 'adm-sched-sum-bad' : ''}`}>
          {bad ? 'The finish is before the start.' : `${days} ${days === 1 ? 'day' : 'days'}, weekends included.`}
        </p>
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          {adding ? 'Add these days' : 'Save dates'}
        </SubmitButton>
      </form>
      ) : null}
    </div>
  )
}
