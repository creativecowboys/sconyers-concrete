'use client'

import { useRef, useState } from 'react'
import Icon from '../_components/Icons'
import SubmitButton from '../_components/SubmitButton'
import { deleteCrew, updateCrew } from './actions'

/**
 * A crew card's title row: the name with small pencil and trash buttons on the
 * right (Dave, Dec 14: the full-width Edit / Delete panels read oddly).
 * Pencil turns the name into an inline field; trash opens a confirm dialog.
 */
export default function CrewHeader({
  id,
  name,
  upcoming,
}: {
  id: string
  name: string
  upcoming: number
}) {
  const [editing, setEditing] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)

  if (editing) {
    return (
      <form action={updateCrew} className="adm-crew-head adm-crew-head-edit">
        <input type="hidden" name="id" value={id} />
        <input
          type="text"
          name="name"
          required
          defaultValue={name}
          aria-label="Crew name"
          autoFocus
          onKeyDown={(event) => event.key === 'Escape' && setEditing(false)}
        />
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
          Save
        </SubmitButton>
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </form>
    )
  }

  return (
    <div className="adm-crew-head">
      <h2>{name}</h2>
      <div className="adm-crew-actions">
        <button
          type="button"
          className="adm-tool-btn"
          title="Rename crew"
          aria-label={`Rename ${name}`}
          onClick={() => setEditing(true)}
        >
          <Icon name="pencil" size={18} />
        </button>
        <button
          type="button"
          className="adm-tool-btn adm-tool-btn-danger"
          title="Delete crew"
          aria-label={`Delete ${name}`}
          onClick={() => dialog.current?.showModal()}
        >
          <Icon name="trash" size={18} />
        </button>
      </div>

      <dialog ref={dialog} className="adm-dialog" aria-labelledby={`del-${id}`}>
        <form action={deleteCrew}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="confirm" value="yes" />
          <h3 id={`del-${id}`}>Delete {name}?</h3>
          <p className="adm-muted">
            This removes the crew, its calendar link and its schedule entries
            {upcoming > 0 ? ` (${upcoming} on the board now)` : ''}. Jobs that had this crew stay, with no crew
            set. It can&apos;t be undone.
          </p>
          <div className="adm-dialog-actions">
            <button type="button" className="adm-btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <SubmitButton className="adm-btn adm-btn-danger" pendingLabel="Deleting…">
              Delete crew
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </div>
  )
}
