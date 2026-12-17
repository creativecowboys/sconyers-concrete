'use client'

import { useState } from 'react'

export type DatedJob = {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
  /** last day of work across every stretch, when the job has more dates */
  last_day?: string | null
}

/** The finish a crew defaults to: the last day of work, or the start alone. */
function workEnd(job: DatedJob): string | null {
  if (!job.start_date) return null
  if (job.last_day && job.last_day >= job.start_date) return job.last_day
  return job.end_date && job.end_date >= job.start_date ? job.end_date : job.start_date
}

/**
 * Job, start and end on the Crews page's "Put a crew on a job" form. Picking a
 * job fills in its own dates, past days included (Dave, Dec 17: "we need the
 * default to be the length of the job, even if it was in the past. Then the
 * option to change the date"); both stay editable.
 */
export default function JobAndDates({ jobs, prefillDay }: { jobs: DatedJob[]; prefillDay: string }) {
  const [jobId, setJobId] = useState('')
  const [start, setStart] = useState(prefillDay)
  const [end, setEnd] = useState('')
  const picked = jobs.find((j) => j.id === jobId)

  function pick(id: string) {
    setJobId(id)
    const job = jobs.find((j) => j.id === id)
    const finish = job ? workEnd(job) : null
    if (job?.start_date && finish) {
      setStart(job.start_date)
      setEnd(finish)
    }
  }

  return (
    <>
      <label className="adm-field">
        <span className="adm-field-label">
          Job <span className="adm-req">*</span>
        </span>
        {/* A crew always goes on a job (Dave, Dec 17). */}
        <select name="job_id" required value={jobId} onChange={(e) => pick(e.target.value)}>
          <option value="" disabled>
            Pick a job
          </option>
          {jobs.map((job) => (
            <option key={job.id} value={job.id}>
              {job.name}
            </option>
          ))}
        </select>
        {picked?.start_date ? (
          <span className="adm-field-hint">
            Dates set to the job&apos;s own, past days included. Change them if this crew only does part.
          </span>
        ) : null}
      </label>

      <div className="adm-grid adm-grid-2">
        <label className="adm-field">
          <span className="adm-field-label">
            Start date <span className="adm-req">*</span>
          </span>
          <input type="date" name="starts_on" required value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">End date (optional)</span>
          <input type="date" name="ends_on" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
    </>
  )
}
