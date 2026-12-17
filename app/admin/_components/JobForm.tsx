import { JOB_STATUS_LABELS, JOB_STATUSES, type Job } from '@/lib/admin/types'
import JobTypeFields from './JobTypeFields'
import SubmitButton from './SubmitButton'

const ERRORS: Record<string, string> = {
  name: 'A job name is required.',
  save: 'That did not save. Try again, and tell Creative Cowboys if it keeps happening.',
}

export type CrewOption = { id: string; name: string }

export default function JobForm({
  action,
  job,
  crews,
  error,
  submitLabel,
  scope,
}: {
  action: (formData: FormData) => void | Promise<void>
  job?: Job
  /** Active crews, alphabetical. The edit page adds the job's current crew even if it has been retired. */
  crews: CrewOption[]
  error?: string
  submitLabel: string
  /** jobs.scope, read on its own (see lib/admin/job-scope.ts) */
  scope?: string | null
}) {
  return (
    <form action={action} className="adm-card">
      {error ? (
        <div className="adm-note adm-note-bad adm-mb">{ERRORS[error] ?? ERRORS.save}</div>
      ) : null}

      {job ? <input type="hidden" name="id" value={job.id} /> : null}

      <h3 className="adm-form-section">The job</h3>

      <label className="adm-field">
        <span className="adm-field-label">
          Job name <span className="adm-req">*</span>
        </span>
        <input type="text" name="name" defaultValue={job?.name ?? ''} required />
      </label>

      <label className="adm-field">
        <span className="adm-field-label">
          General contractor / client
        </span>
        <input type="text" name="client_name" defaultValue={job?.client_name ?? ''} />
      </label>

      <label className="adm-field">
        <span className="adm-field-label">Site address</span>
        <input type="text" name="address" defaultValue={job?.address ?? ''} />
      </label>

      <div className="adm-grid adm-grid-2">
        <label className="adm-field">
          <span className="adm-field-label">City</span>
          <input type="text" name="city" defaultValue={job?.city ?? ''} />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">County</span>
          <input type="text" name="county" defaultValue={job?.county ?? ''} />
        </label>
      </div>

      <h3 className="adm-form-section">Schedule</h3>

      <label className="adm-field">
        <span className="adm-field-label">Status</span>
        <select name="status" defaultValue={job?.status ?? 'active'}>
          {JOB_STATUSES.map((value) => (
            <option key={value} value={value}>
              {JOB_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
      </label>

      <div className="adm-grid adm-grid-2">
        <label className="adm-field">
          <span className="adm-field-label">Start date</span>
          <input type="date" name="start_date" defaultValue={job?.start_date ?? ''} />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Finish date</span>
          <input type="date" name="end_date" defaultValue={job?.end_date ?? ''} />
        </label>
      </div>

      <label className="adm-field">
        <span className="adm-field-label">
          Crew
          {crews.length === 0 ? (
            <span className="adm-field-hint">
              No crews set up yet. Add one on the Crews page and it will show here.
            </span>
          ) : (
            <span className="adm-field-hint">
              Gets every day from start to finish, past days included. For a second crew or
              different dates, use Crew days on this job on the job page.
            </span>
          )}
        </span>
        <select name="crew_id" defaultValue={job?.crew_id ?? ''}>
          <option value="">No crew yet</option>
          {crews.map((crew) => (
            <option key={crew.id} value={crew.id}>
              {crew.name}
            </option>
          ))}
        </select>
      </label>

      <h3 className="adm-form-section">Billing</h3>

      {/* Day rate or 80/20, and the numbers that go with it. Client-side only for the toggle and the live split. */}
      <JobTypeFields job={job} />

      <h3 className="adm-form-section">Scope</h3>

      <label className="adm-field">
        <span className="adm-field-label">
          Scope of work
          <span className="adm-field-hint">One scope per line, like 4&quot; sidewalk or curb and gutter.</span>
        </span>
        <textarea name="scope" rows={5} defaultValue={scope ?? ''} />
      </label>

      <h3 className="adm-form-section">Notes for the crew</h3>

      <label className="adm-field">
        <span className="adm-field-label">
          Notes
        </span>
        <textarea name="notes" defaultValue={job?.notes ?? ''} />
      </label>

      <SubmitButton className="adm-btn adm-btn-primary adm-btn-block" pendingLabel="Saving…">
        {submitLabel}
      </SubmitButton>
    </form>
  )
}
