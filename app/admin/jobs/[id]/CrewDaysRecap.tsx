import { dayRuns, type CrewRecap, type DayRun } from '@/lib/admin/billing-days'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 24", with the year added when it is not this year. */
function short(iso: string, thisYear: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return y === thisYear ? `${MONTHS[m - 1]} ${d}` : `${MONTHS[m - 1]} ${d}, ${y}`
}

function runLabel(run: DayRun, thisYear: number) {
  if (run.days === 1) return short(run.from, thisYear)
  return `${short(run.from, thisYear)} – ${short(run.to, thisYear)} (${run.days})`
}

function plural(n: number) {
  return `${n} ${n === 1 ? 'day' : 'days'}`
}

/**
 * The job page's billing-day recap (Dave, Dec 17): each crew on the job, the
 * days it has worked so far and the days still booked, weekends included.
 */
export default function CrewDaysRecap({ recap, today }: { recap: CrewRecap[]; today: string }) {
  const thisYear = Number(today.slice(0, 4))
  const onSite = new Set(recap.flatMap((r) => r.worked)).size

  return (
    <>
      <h2 className="adm-mt-lg adm-mb">Crew days on this job</h2>
      <p className="adm-small adm-mb">
        A recap for billing: every day each crew is on the calendar for this job, weekends
        included. Days up to today count as worked.
      </p>
      {recap.length === 0 ? (
        <div className="adm-empty">No crew booked on this job yet.</div>
      ) : (
        <div className="adm-stack">
          {recap.map((crew) => (
            <div key={crew.crewId} className="adm-row">
              <div className="adm-row-title">
                <span>{crew.crewName}</span>
                <span className={crew.worked.length > 0 ? 'adm-badge adm-badge-ok' : 'adm-badge'}>
                  {plural(crew.worked.length)} worked
                </span>
              </div>
              {crew.worked.length > 0 ? (
                <div className="adm-row-meta">
                  Worked: {dayRuns(crew.worked).map((run) => runLabel(run, thisYear)).join(', ')}
                </div>
              ) : null}
              {crew.booked.length > 0 ? (
                <div className="adm-row-meta">
                  Still booked, {plural(crew.booked.length)}:{' '}
                  {dayRuns(crew.booked).map((run) => runLabel(run, thisYear)).join(', ')}
                </div>
              ) : null}
            </div>
          ))}
          {recap.length > 1 ? (
            <p className="adm-small adm-muted">
              {plural(recap.reduce((n, r) => n + r.worked.length, 0))} worked across all crews ·{' '}
              {plural(onSite)} with at least one crew on site.
            </p>
          ) : null}
        </div>
      )}
    </>
  )
}
