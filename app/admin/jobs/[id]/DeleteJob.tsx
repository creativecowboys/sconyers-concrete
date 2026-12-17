'use client'

import { useRef } from 'react'
import type { JobDeleteCounts } from '@/lib/admin/job-delete'
import SubmitButton from '../../_components/SubmitButton'
import { deleteJob } from '../actions'

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * Delete a job (Dave, Dec 17: "next to edit, lets put a delete button. Lets
 * also put a delete feature inside of edit."). A button that opens a dialog
 * naming the job and saying what goes with it and what stays.
 */
export default function DeleteJob({
  jobId,
  jobName,
  counts,
  label = 'Delete',
  className = 'adm-btn adm-btn-sm',
}: {
  jobId: string
  jobName: string
  counts: JobDeleteCounts
  label?: string
  className?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const goes: string[] = []
  if (counts.bookings > 0) goes.push(plural(counts.bookings, 'crew booking', 'crew bookings'))
  if (counts.sovLines > 0) goes.push(plural(counts.sovLines, 'Schedule of Values line', 'Schedule of Values lines'))
  const stays: string[] = []
  if (counts.media > 0) stays.push(plural(counts.media, 'photo or video', 'photos and videos'))
  if (counts.changes > 0) stays.push(plural(counts.changes, 'flagged change', 'flagged changes'))

  return (
    <>
      <button type="button" className={className} onClick={() => dialog.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className="adm-dialog"
        aria-labelledby={`del-job-${jobId}`}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close()
        }}
      >
        <form action={deleteJob}>
          <input type="hidden" name="id" value={jobId} />
          <input type="hidden" name="confirm" value="yes" />
          <h3 id={`del-job-${jobId}`}>Delete {jobName}?</h3>
          <p>
            {goes.length > 0
              ? `This deletes the job and its ${goes.join(' and ')}, so those days come off the crew calendars.`
              : 'This deletes the job. No crew is booked on it.'}
          </p>
          {stays.length > 0 ? (
            <p className="adm-muted">
              Its {stays.join(' and ')} stay on file under the name &ldquo;{jobName}&rdquo;, no longer linked to a job.
            </p>
          ) : null}
          <p className="adm-muted">This can&apos;t be undone.</p>
          <div className="adm-dialog-actions">
            <button type="button" className="adm-btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <SubmitButton className="adm-btn adm-btn-danger" pendingLabel="Deleting…">
              Delete job
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  )
}
