'use client'

import { useState } from 'react'
import Icon from '../../_components/Icons'
import SubmitButton from '../../_components/SubmitButton'
import { updateJobNotes } from '../actions'

/**
 * The Notes row on the job page, with a pencil beside it (Dave, Dec 17: "add
 * a pencil icon so we can start typing notes without hitting edit"). The
 * pencil turns the notes into a text box right in the row, with the cursor
 * at the end so typing picks up where the notes left off.
 */
export default function JobNotes({
  jobId,
  notes,
  canEdit,
}: {
  jobId: string
  notes: string | null
  canEdit: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(notes ?? '')

  if (!editing) {
    return (
      <span className="adm-notes-view">
        <span className="adm-multiline">{notes || '—'}</span>
        {canEdit ? (
          <button
            type="button"
            className="adm-tool-btn adm-dates-pencil"
            title="Edit notes"
            aria-label="Edit the job notes"
            onClick={() => {
              setValue(notes ?? '')
              setEditing(true)
            }}
          >
            <Icon name="pencil" size={18} />
          </button>
        ) : null}
      </span>
    )
  }

  return (
    <form
      action={updateJobNotes}
      className="adm-dates-edit adm-notes-edit"
      onKeyDown={(event) => event.key === 'Escape' && setEditing(false)}
      onSubmit={(event) => {
        // Nothing changed: just close.
        if (value.trim() === (notes ?? '').trim()) {
          event.preventDefault()
          setEditing(false)
        }
      }}
    >
      <input type="hidden" name="id" value={jobId} />
      <textarea
        name="notes"
        rows={6}
        value={value}
        autoFocus
        aria-label="Job notes"
        placeholder="Type notes for this job"
        onFocus={(event) => {
          const end = event.target.value.length
          event.target.setSelectionRange(end, end)
        }}
        onChange={(event) => setValue(event.target.value)}
      />
      <div className="adm-dates-actions">
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          Save notes
        </SubmitButton>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
