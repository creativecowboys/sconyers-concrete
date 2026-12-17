'use client'

import { useState } from 'react'
import Icon from '../../_components/Icons'
import SubmitButton from '../../_components/SubmitButton'
import { updateJobNotes, updateJobScope } from '../actions'

/**
 * The Notes row on the job page, with a pencil beside it (Dave, Dec 17: "add
 * a pencil icon so we can start typing notes without hitting edit"). The
 * pencil turns the notes into a text box right in the row, with the cursor
 * at the end so typing picks up where the notes left off.
 *
 * The Scope row uses the same thing (field="scope", Dave, Dec 17): one scope
 * per line, shown as a list.
 */
export default function JobNotes({
  jobId,
  notes,
  canEdit,
  field = 'notes',
}: {
  jobId: string
  notes: string | null
  canEdit: boolean
  field?: 'notes' | 'scope'
}) {
  const isScope = field === 'scope'
  const lines = isScope
    ? (notes ?? '')
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
        .filter(Boolean)
    : []
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(notes ?? '')

  if (!editing) {
    return (
      <span className="adm-notes-view">
        {isScope && lines.length > 0 ? (
          <ul className="adm-scope-list">
            {lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        ) : (
          <span className="adm-multiline">{notes || '—'}</span>
        )}
        {canEdit ? (
          <button
            type="button"
            className="adm-tool-btn adm-dates-pencil"
            title={isScope ? 'Edit scope' : 'Edit notes'}
            aria-label={isScope ? 'Edit the job scope' : 'Edit the job notes'}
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
      action={isScope ? updateJobScope : updateJobNotes}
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
        name={field}
        rows={6}
        value={value}
        autoFocus
        aria-label={isScope ? 'Job scope' : 'Job notes'}
        placeholder={isScope ? 'One scope per line, like 4" sidewalk' : 'Type notes for this job'}
        onFocus={(event) => {
          const end = event.target.value.length
          event.target.setSelectionRange(end, end)
        }}
        onChange={(event) => setValue(event.target.value)}
      />
      <div className="adm-dates-actions">
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          {isScope ? 'Save scope' : 'Save notes'}
        </SubmitButton>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
