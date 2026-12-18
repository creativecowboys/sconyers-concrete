import { dayRuns, recapBlocks, type CrewRecap } from '@/lib/admin/billing-days'
import SubmitButton from '../../_components/SubmitButton'
import { addCrewToJob, setCrewJobDates } from '../crew-actions'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 24", with the year added when it is not this year. */
function short(iso: string, thisYear: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return y === thisYear ? `${MONTHS[m - 1]} ${d}` : `${MONTHS[m - 1]} ${d}, ${y}`
}

/**
 * The second and third stretch for a crew that leaves the job and comes back
 * (Dave, Dec 18: Gabriel's crew one day on the 21st, back on the 28th for 4
 * days). Folded away unless the crew already works the job in stretches.
 */
function MoreStretches({ runs }: { runs: { from: string; to: string }[] }) {
  return (
    <details className="adm-crew-stretches adm-mb" open={runs.length > 0}>
      <summary>+ Back on the job after a break</summary>
      {[0, 1].map((i) => (
        <div key={i} className="adm-grid adm-grid-2 adm-mt">
          <label className="adm-field">
            <span className="adm-field-label">{i === 0 ? 'Back on' : 'Then back on'}</span>
            <input type="date" name={`start${i + 2}`} defaultValue={runs[i]?.from ?? ''} />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Finishes (empty = one day)</span>
            <input type="date" name={`end${i + 2}`} defaultValue={runs[i] && runs[i].to !== runs[i].from ? runs[i].to : ''} />
          </label>
        </div>
      ))}
      <p className="adm-field-hint">The crew is off the job on the days between.</p>
    </details>
  )
}

function plural(n: number) {
  return `${n} ${n === 1 ? 'day' : 'days'}`
}

/**
 * The job page's billing-day recap (Dave, Dec 17): each crew on the job, the
 * days it has worked so far and the days still booked, weekends included.
 *
 * The office can also change one crew's dates here, or add a crew (a second
 * one included) with its own dates. The add form starts on the job's own
 * dates, past days included (Dave, Dec 17: "we need the default to be the
 * length of the job, even if it was in the past").
 */
export default function CrewDaysRecap({
  recap,
  today,
  canEdit,
  jobId,
  jobStart,
  jobEnd,
  crews,
}: {
  recap: CrewRecap[]
  today: string
  canEdit: boolean
  jobId: string
  jobStart: string | null
  jobEnd: string | null
  crews: { id: string; name: string }[]
}) {
  const thisYear = Number(today.slice(0, 4))
  const onSite = new Set(recap.flatMap((r) => r.worked)).size
  const addStart = jobStart ?? today
  const addEnd = jobEnd && jobEnd >= addStart ? jobEnd : addStart
  const onJob = new Set(recap.map((r) => r.crewId))

  return (
    <>
      <h2 className="adm-mt-lg adm-mb" id="crew-days">Crew days on this job</h2>
      <p className="adm-small adm-mb">
        A recap for billing: every day each crew is on the calendar for this job, weekends
        included. Days up to today count as worked.
      </p>
      {recap.length === 0 ? (
        <div className="adm-empty">No crew booked on this job yet.</div>
      ) : (
        <div className="adm-stack">
          {recap.map((crew) => {
            const all = [...crew.worked, ...crew.booked]
            // Up to three stretches show as they are; more than that starts
            // from one start-to-finish, as before.
            const runs = dayRuns(all)
            const split = runs.length > 1 && runs.length <= 3
            const first = split ? runs[0] : { from: all[0], to: all[all.length - 1] }
            return (
              <div key={crew.crewId} className="adm-row">
                <div className="adm-row-title">
                  <span>{crew.crewName}</span>
                  <span className={crew.worked.length > 0 ? 'adm-badge adm-badge-ok' : 'adm-badge'}>
                    {plural(crew.worked.length)} worked
                  </span>
                </div>
                {/* One block per stretch of back-to-back days (Dave, Dec 18). */}
                <ul className="adm-recap-blocks">
                  {recapBlocks(crew.worked, crew.booked).map((block) => (
                    <li key={block.from} className="adm-recap-block">
                      <span className="adm-recap-block-dates">
                        {block.days === 1
                          ? short(block.from, thisYear)
                          : `${short(block.from, thisYear)} – ${short(block.to, thisYear)}`}
                      </span>
                      <span className="adm-recap-block-days">{plural(block.days)}</span>
                      <span className="adm-small adm-muted">
                        {block.worked === block.days
                          ? 'worked'
                          : block.worked === 0
                            ? 'booked'
                            : `${block.worked} worked, ${block.days - block.worked} booked`}
                      </span>
                    </li>
                  ))}
                </ul>
                {crew.booked.length > 0 ? (
                  <div className="adm-row-meta">Still booked: {plural(crew.booked.length)}</div>
                ) : null}
                {canEdit && all.length > 0 ? (
                  <details className="adm-crew-dates">
                    <summary>Change {crew.crewName}&apos;s dates</summary>
                    <form action={setCrewJobDates} className="adm-crew-dates-form">
                      <input type="hidden" name="job_id" value={jobId} />
                      <input type="hidden" name="crew_id" value={crew.crewId} />
                      <div className="adm-grid adm-grid-2">
                        <label className="adm-field">
                          <span className="adm-field-label">Starts</span>
                          <input type="date" name="start" required defaultValue={first.from} />
                        </label>
                        <label className="adm-field">
                          <span className="adm-field-label">Finishes</span>
                          <input type="date" name="end" required defaultValue={first.to} />
                        </label>
                      </div>
                      <MoreStretches runs={split ? runs.slice(1) : []} />
                      <p className="adm-field-hint adm-mb">
                        {crew.crewName} gets every day of these dates on this job, weekends and past
                        days included. Days outside them come off.
                      </p>
                      <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
                        Save dates
                      </SubmitButton>
                    </form>
                  </details>
                ) : null}
              </div>
            )
          })}
          {recap.length > 1 ? (
            <p className="adm-small adm-muted">
              {plural(recap.reduce((n, r) => n + r.worked.length, 0))} worked across all crews ·{' '}
              {plural(onSite)} with at least one crew on site.
            </p>
          ) : null}
        </div>
      )}

      {canEdit && crews.length > 0 ? (
        <details className="adm-card adm-mt adm-crew-add" open={recap.length === 0}>
          <summary>{recap.length === 0 ? 'Put a crew on this job' : 'Add another crew'}</summary>
          <form action={addCrewToJob} className="adm-mt">
            <input type="hidden" name="job_id" value={jobId} />
            <label className="adm-field">
              <span className="adm-field-label">Crew <span className="adm-req">*</span></span>
              <select name="crew_id" required defaultValue="">
                <option value="" disabled>Pick a crew</option>
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {onJob.has(c.id) ? ' (already on this job)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="adm-grid adm-grid-2">
              <label className="adm-field">
                <span className="adm-field-label">Starts</span>
                <input type="date" name="start" required defaultValue={addStart} />
              </label>
              <label className="adm-field">
                <span className="adm-field-label">Finishes</span>
                <input type="date" name="end" required defaultValue={addEnd} />
              </label>
            </div>
            <MoreStretches runs={[]} />
            <p className="adm-field-hint adm-mb">
              {jobStart && jobEnd
                ? 'Starts on the job’s own dates, past days included. Change them if this crew only does part of the job.'
                : 'This job has no dates yet, so pick the days this crew is on it.'}
            </p>
            <SubmitButton className="adm-btn adm-btn-primary adm-btn-sm" pendingLabel="Saving…">
              Book crew
            </SubmitButton>
          </form>
        </details>
      ) : null}
    </>
  )
}
