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
  /** last day of work across every stretch, when the job has more dates */
  last_day?: string | null
  /** the job has more than one stretch of work */
  has_breaks?: boolean
}

/** The finish a crew defaults to: the last day of work, or the start alone. */
function workEnd(job: SchedJob): string | null {
  if (!job.start_date) return null
  if (job.last_day && job.last_day >= job.start_date) return job.last_day
  return job.end_date && job.end_date >= job.start_date ? job.end_date : job.start_date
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
  const [mode, setMode] = useState<'crew' | 'job' | 'rain'>('crew')
  const [rainAction, setRainAction] = useState<'add' | 'clear'>('add')
  const [start, setStart] = useState(today)
  const [days, setDays] = useState(1)
  const [end, setEnd] = useState(today)
  const [jobId, setJobId] = useState('')
  // Dec 18 (Josh): picking a job that already has dates used to move it, so
  // the old dates were lost. Now it adds these days by default.
  const [jobAction, setJobAction] = useState<'add' | 'move'>('add')
  const [formKey, setFormKey] = useState(0)

  // Every day counts, weekends included (Dave, Dec 17: "weekends need to be
  // scheduled the same as a weekday, lets not skip them").
  function switchMode(next: 'crew' | 'job' | 'rain') {
    setMode(next)
    setJobId('')
    setJobAction('add')
    setRainAction('add')
  }

  function open(day: string) {
    setStart(day)
    setDays(1)
    setEnd(spanEnd(day, 1))
    setJobId('')
    setJobAction('add')
    setRainAction('add')
    setFormKey((k) => k + 1)
    dialogRef.current?.showModal()
  }

  // A crew goes on for the whole job by default, past days included (Dave,
  // Dec 17: "we need the default to be the length of the job, even if it was
  // in the past. Then the option to change the date").
  function pickCrewJob(id: string) {
    setJobId(id)
    const job = jobs.find((j) => j.id === id)
    const finish = job ? workEnd(job) : null
    if (job?.start_date && finish) {
      setStart(job.start_date)
      setEnd(finish)
      setDays(0)
    }
  }

  // Keep the finish date in step with the quick picks.
  function pickSpan(n: number) {
    setDays(n)
    setEnd(spanEnd(start, n))
  }
  function changeStart(value: string) {
    if (!value) return
    setStart(value)
    setEnd(spanEnd(value, days || 1))
  }
  function changeEnd(value: string) {
    if (!value) return
    setEnd(value)
    setDays(0) // typed by hand: no chip is "the" span any more
  }

  const dayCount = useMemo(() => spanDates(start, end).length, [start, end])
  const badEnd = end < start
  const crewMode = mode === 'crew'
  const rainMode = mode === 'rain'
  // A crew always goes on a job (Dave, Dec 17: "the crews should not be able
  // to be on the caledar, without being attached to a job").
  const blocked = badEnd || (crewMode && (!jobId || jobs.length === 0))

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

          <div className="adm-seg adm-seg-3" role="tablist" aria-label="What to schedule">
            <button type="button" role="tab" aria-selected={crewMode} className={crewMode ? 'is-on' : ''} onClick={() => switchMode('crew')}>
              Book a crew
            </button>
            <button type="button" role="tab" aria-selected={mode === 'job'} className={mode === 'job' ? 'is-on' : ''} onClick={() => switchMode('job')}>
              Schedule a job
            </button>
            {/* Dave, Dec 17: "can we add, weather next to schedule a job. so
                that on a rainy day, they can't work. that rain day can show." */}
            <button type="button" role="tab" aria-selected={rainMode} className={rainMode ? 'is-on' : ''} onClick={() => switchMode('rain')}>
              Weather
            </button>
          </div>
          <input type="hidden" name="mode" value={mode} />

          {rainMode ? (
            <>
              <fieldset className="adm-fieldset">
                <legend className="adm-field-label">Rain day</legend>
                <div className="adm-chips">
                  <button
                    type="button"
                    className={rainAction === 'add' ? 'adm-chip is-on' : 'adm-chip'}
                    aria-pressed={rainAction === 'add'}
                    onClick={() => setRainAction('add')}
                  >
                    Rained out
                  </button>
                  <button
                    type="button"
                    className={rainAction === 'clear' ? 'adm-chip is-on' : 'adm-chip'}
                    aria-pressed={rainAction === 'clear'}
                    onClick={() => setRainAction('clear')}
                  >
                    Take rain off
                  </button>
                </div>
                <input type="hidden" name="rain_action" value={rainAction} />
              </fieldset>
              <label className="adm-field">
                <span className="adm-field-label">Which jobs</span>
                <select name="rain_job" defaultValue="all">
                  <option value="all">Every job that day</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.name}</option>
                  ))}
                </select>
                <span className="adm-field-hint">
                  {rainAction === 'add'
                    ? 'The job turns red on the calendar on those days. Crew bookings and job dates stay as they are.'
                    : 'Every job takes off all rain marked on those days. One job takes off only its own.'}
                </span>
              </label>
            </>
          ) : crewMode ? (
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
                <span className="adm-field-label">On which job <span className="adm-req">*</span></span>
                <select name="job_id" required value={jobId} onChange={(e) => pickCrewJob(e.target.value)}>
                  <option value="" disabled>Pick a job</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.name}</option>
                  ))}
                </select>
                {jobs.length === 0 ? (
                  <span className="adm-field-hint">No open jobs yet. Use Schedule a job to start one.</span>
                ) : pickedJob?.start_date ? (
                  <span className="adm-field-hint">
                    Set to the job&apos;s dates, {pretty(pickedJob.start_date)} – {pretty(workEnd(pickedJob) ?? pickedJob.start_date)}, past days
                    included{pickedJob.has_breaks ? ', with the breaks between its dates left off' : ''}. Change them below if this crew only does part.
                  </span>
                ) : null}
              </label>
            </>
          ) : (
            <>
              <label className="adm-field">
                <span className="adm-field-label">Job <span className="adm-req">*</span></span>
                <select
                  name="job_id"
                  required
                  value={jobId}
                  onChange={(e) => {
                    setJobId(e.target.value)
                    setJobAction('add')
                  }}
                >
                  <option value="" disabled>Pick a job</option>
                  <option value="new">+ New job</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.name}</option>
                  ))}
                </select>
                {pickedJob?.start_date ? (
                  <span className="adm-field-hint">
                    Already on {pretty(pickedJob.start_date)} – {pretty(workEnd(pickedJob) ?? pickedJob.start_date)}.
                  </span>
                ) : null}
              </label>
              {pickedJob?.start_date ? (
                <div className="adm-stack adm-sched-jobaction" role="radiogroup" aria-label="What to do with these days">
                  <input type="hidden" name="job_action" value={jobAction} />
                  <label className="adm-check">
                    <input type="radio" name="job_action_pick" checked={jobAction === 'add'} onChange={() => setJobAction('add')} />
                    <span>
                      Add these days to the job
                      <small>Keeps the dates it already has. The days in between stay off.</small>
                    </span>
                  </label>
                  <label className="adm-check">
                    <input type="radio" name="job_action_pick" checked={jobAction === 'move'} onChange={() => setJobAction('move')} />
                    <span>
                      Move the job to these days
                      <small>Replaces its first dates, and its crews move with it.</small>
                    </span>
                  </label>
                </div>
              ) : null}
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
                  <option value="">
                    {pickedJob?.start_date && jobAction === 'add'
                      ? 'No crew yet'
                      : pickedJob?.crew_id
                        ? 'Keep the crew it has'
                        : 'No crew yet'}
                  </option>
                  {pickedJob?.start_date && jobAction === 'add' ? (
                    <option value="all">Every crew already on this job</option>
                  ) : null}
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <span className="adm-field-hint">
                  Optional. With no crew, the job still shows on the calendar and you can add a crew later.
                </span>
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

          <div className={blocked ? 'adm-sched-sum adm-sched-sum-bad' : 'adm-sched-sum'}>
            {badEnd
              ? 'The finish is before the start.'
              : crewMode && !jobId
                ? 'Pick the job this crew is on.'
                : `${pretty(start)} → ${pretty(end)} · ${dayCount} ${dayCount === 1 ? 'day' : 'days'}`}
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
              <SubmitButton pendingLabel="Saving…">
                {rainMode
                  ? rainAction === 'add'
                    ? 'Mark rain day'
                    : 'Take rain off'
                  : crewMode
                    ? 'Book crew'
                    : pickedJob?.start_date && jobAction === 'add'
                      ? 'Add these days'
                      : 'Save dates'}
              </SubmitButton>
            )}
          </div>
        </form>
      </dialog>
    </div>
  )
}
