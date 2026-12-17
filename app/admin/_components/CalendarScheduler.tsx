'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { scheduleFromCalendar } from '../_actions/calendar'
import { SPAN_PRESETS, spanDates, spanEnd } from '@/lib/admin/span'
import SubmitButton from './SubmitButton'

export type SchedCrew = { id: string; name: string }
export type SchedJob = {
  id: string
  name: string
  status: string
  start_date: string | null
  end_date: string | null
  crew_id: string | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function pretty(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${WEEKDAYS[dow]}, ${MONTHS[m - 1]} ${d}`
}

/**
 * Click any day on the home calendar (Dave, Dec 15) → a dialog to book a crew
 * there or put a job on those dates, and pick how long. Anything inside the
 * wrapped calendar with `data-schedule-day="YYYY-MM-DD"` opens it on that day,
 * so the calendar itself stays a server component.
 */
export default function CalendarScheduler({
  crews,
  jobs,
  today,
  children,
}: {
  crews: SchedCrew[]
  jobs: SchedJob[]
  today: string
  children: React.ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<'crew' | 'job'>('crew')
  const [start, setStart] = useState(today)
  const [days, setDays] = useState(1)
  const [end, setEnd] = useState(today)
  const [weekends, setWeekends] = useState(false)
  const [jobId, setJobId] = useState('')
  const [formKey, setFormKey] = useState(0)

  // Weekends only count for a crew booking; a job's schedule is always Mon–Fri.
  const wk = mode === 'crew' && weekends

  function switchMode(next: 'crew' | 'job') {
    setMode(next)
    setJobId('')
    if (days > 0) setEnd(spanEnd(start, days, next === 'crew' && weekends))
  }

  function open(day: string) {
    setStart(day)
    setDays(1)
    setEnd(spanEnd(day, 1, wk))
    setJobId('')
    setFormKey((k) => k + 1)
    dialogRef.current?.showModal()
  }

  // Keep the finish date in step with the quick picks.
  function pickSpan(n: number) {
    setDays(n)
    setEnd(spanEnd(start, n, wk))
  }
  function changeStart(value: string) {
    if (!value) return
    setStart(value)
    setEnd(spanEnd(value, days || 1, wk))
  }
  function changeWeekends(on: boolean) {
    setWeekends(on)
    setEnd(spanEnd(start, days, on))
  }
  function changeEnd(value: string) {
    if (!value) return
    setEnd(value)
    setDays(0) // typed by hand: no chip is "the" span any more
  }

  const workDays = useMemo(() => spanDates(start, end, wk).length, [start, end, wk])
  const badEnd = end < start
  const crewMode = mode === 'crew'
  const blocked = badEnd || (crewMode && workDays === 0)

  // Close on a click on the backdrop, like every other dialog people know.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onClick = (event: MouseEvent) => {
      if (event.target === dialog) dialog.close()
    }
    dialog.addEventListener('click', onClick)
    return () => dialog.removeEventListener('click', onClick)
  }, [])

  const pickedJob = jobs.find((j) => j.id === jobId)

  return (
    <div
      className="adm-sched-host"
      onClick={(event) => {
        const target = (event.target as HTMLElement).closest<HTMLElement>('[data-schedule-day]')
        // Bars are links to the job: let those through.
        if (!target || (event.target as HTMLElement).closest('a')) return
        event.preventDefault()
        open(target.dataset.scheduleDay!)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        const target = (event.target as HTMLElement).closest<HTMLElement>('[data-schedule-day]')
        if (!target || target !== event.target) return
        event.preventDefault()
        open(target.dataset.scheduleDay!)
      }}
    >
      {children}

      <dialog ref={dialogRef} className="adm-dialog adm-sched-dialog" aria-labelledby="adm-sched-title">
        <form action={scheduleFromCalendar} key={formKey}>
          <div className="adm-sched-dialog-head">
            <div>
              <p className="adm-eyebrow">Schedule</p>
              <h3 id="adm-sched-title">{pretty(start)}</h3>
            </div>
            <button
              type="button"
              className="adm-tool-btn adm-dialog-close"
              aria-label="Close"
              title="Close"
              onClick={() => dialogRef.current?.close()}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <div className="adm-seg" role="tablist" aria-label="What to schedule">
            <button type="button" role="tab" aria-selected={crewMode} className={crewMode ? 'is-on' : ''} onClick={() => switchMode('crew')}>
              Book a crew
            </button>
            <button type="button" role="tab" aria-selected={!crewMode} className={!crewMode ? 'is-on' : ''} onClick={() => switchMode('job')}>
              Schedule a job
            </button>
          </div>
          <input type="hidden" name="mode" value={mode} />

          {crewMode ? (
            <>
              <label className="adm-field">
                <span className="adm-field-label">Crew <span className="adm-req">*</span></span>
                <select name="crew_id" required defaultValue="">
                  <option value="" disabled>Pick a crew</option>
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                {crews.length === 0 ? (
                  <span className="adm-field-hint">No crews yet — add one on the Crews page first.</span>
                ) : null}
              </label>
              <label className="adm-field">
                <span className="adm-field-label">On which job</span>
                <select name="job_id" value={jobId} onChange={(e) => setJobId(e.target.value)}>
                  <option value="">Not a job (shop day, training…)</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.name}</option>
                  ))}
                </select>
              </label>
              {!jobId ? (
                <label className="adm-field">
                  <span className="adm-field-label">What for <span className="adm-req">*</span></span>
                  <input type="text" name="title" required maxLength={200} placeholder="e.g. Shop day" />
                </label>
              ) : null}
            </>
          ) : (
            <>
              <label className="adm-field">
                <span className="adm-field-label">Job <span className="adm-req">*</span></span>
                <select name="job_id" required value={jobId} onChange={(e) => setJobId(e.target.value)}>
                  <option value="" disabled>Pick a job</option>
                  <option value="new">+ New job</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.name}</option>
                  ))}
                </select>
                {pickedJob?.start_date && pickedJob.end_date ? (
                  <span className="adm-field-hint">
                    Now {pretty(pickedJob.start_date)} – {pretty(pickedJob.end_date)}. Saving moves it to the dates below.
                  </span>
                ) : null}
              </label>
              {jobId === 'new' ? (
                <label className="adm-field">
                  <span className="adm-field-label">New job name <span className="adm-req">*</span></span>
                  <input type="text" name="new_name" required maxLength={200} placeholder="e.g. Tanner outparcel slab" />
                  <span className="adm-field-hint">Add the address, contractor and numbers on the job page after.</span>
                </label>
              ) : null}
              <label className="adm-field">
                <span className="adm-field-label">Crew</span>
                <select name="crew_id" defaultValue="">
                  <option value="">{pickedJob?.crew_id ? 'Keep the crew it has' : 'No crew yet'}</option>
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <span className="adm-field-hint">With a crew, every working day goes on that crew&apos;s calendar.</span>
              </label>
            </>
          )}

          <fieldset className="adm-fieldset">
            <legend className="adm-field-label">How long</legend>
            <div className="adm-chips">
              {SPAN_PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  className={days === p.days ? 'adm-chip is-on' : 'adm-chip'}
                  aria-pressed={days === p.days}
                  onClick={() => pickSpan(p.days)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="adm-sched-dates">
            <label className="adm-field">
              <span className="adm-field-label">Starts</span>
              <input type="date" name="start" value={start} onChange={(e) => changeStart(e.target.value)} required />
            </label>
            <label className="adm-field">
              <span className="adm-field-label">Finishes</span>
              <input type="date" name="end" value={end} min={start} onChange={(e) => changeEnd(e.target.value)} required />
            </label>
          </div>

          {crewMode ? (
            <label className="adm-check">
              <input type="checkbox" name="weekends" checked={weekends} onChange={(e) => changeWeekends(e.target.checked)} />
              <span>Working Saturdays and Sundays too</span>
            </label>
          ) : null}

          <div className={blocked ? 'adm-sched-sum adm-sched-sum-bad' : 'adm-sched-sum'}>
            {badEnd
              ? 'The finish is before the start.'
              : crewMode && workDays === 0
                ? 'That span is only a weekend. Tick Saturdays and Sundays, or pick a weekday.'
                : `${pretty(start)} → ${pretty(end)} · ${workDays} ${wk ? 'day' : 'working day'}${workDays === 1 ? '' : 's'}`}
          </div>

          <div className="adm-dialog-actions">
            <button type="button" className="adm-btn" onClick={() => dialogRef.current?.close()}>
              Cancel
            </button>
            {blocked ? (
              <button type="button" className="adm-btn adm-btn-primary" disabled>
                {crewMode ? 'Book crew' : 'Save dates'}
              </button>
            ) : (
              <SubmitButton pendingLabel="Saving…">{crewMode ? 'Book crew' : 'Save dates'}</SubmitButton>
            )}
          </div>
        </form>
      </dialog>
    </div>
  )
}
