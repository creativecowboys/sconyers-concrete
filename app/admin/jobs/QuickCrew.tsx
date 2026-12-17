import SubmitButton from '../_components/SubmitButton'
import { addCrewToJob } from './crew-actions'

/**
 * "Add a crew" under a job card on the job board (Dave, Dec 17: "on the job
 * board, can we add a quick option to add a crew there"). Starts on the job's
 * own dates, past days included, like Add another crew on the job page; days
 * the crew already has on the job are not booked twice.
 */
export default function QuickCrew({
  jobId,
  jobName,
  start,
  end,
  today,
  crews,
}: {
  jobId: string
  jobName: string
  start: string | null
  end: string | null
  today: string
  crews: { id: string; name: string }[]
}) {
  if (crews.length === 0) return null
  const from = start ?? today
  const to = end && end >= from ? end : from
  return (
    <details className="adm-jobcard-quick">
      <summary>+ Add a crew</summary>
      <form action={addCrewToJob} className="adm-jobcard-quick-form">
        <input type="hidden" name="job_id" value={jobId} />
        <input type="hidden" name="from" value="board" />
        <label className="adm-field">
          <span className="adm-field-label">Crew</span>
          <select name="crew_id" required defaultValue="" aria-label={`Crew for ${jobName}`}>
            <option value="" disabled>
              Pick a crew
            </option>
            {crews.map((crew) => (
              <option key={crew.id} value={crew.id}>
                {crew.name}
              </option>
            ))}
          </select>
        </label>
        <div className="adm-dates-fields">
          <label className="adm-field">
            <span className="adm-field-label">Starts</span>
            <input type="date" name="start" required defaultValue={from} />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Finishes</span>
            <input type="date" name="end" required defaultValue={to} />
          </label>
        </div>
        <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Adding…">
          Add crew
        </SubmitButton>
      </form>
    </details>
  )
}
