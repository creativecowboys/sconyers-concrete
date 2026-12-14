import Link from 'next/link'
import type { TimelineRow } from '@/lib/admin/timeline'
import { addDays, shortDate, weekdayOf } from '@/lib/admin/week'
import TimelineScroll from './TimelineScroll'

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/**
 * Home page timeline (Dave, Dec 14): each job's duration as a bar with the
 * crews booked on it as blocks underneath, so they can be lined up. Crew days
 * outside the job's dates show striped red; weekdays inside the job with no
 * crew are counted in the job's line.
 */
export default function JobTimeline({
  days,
  rows,
  today,
  windowStart,
  homeWindow,
}: {
  days: string[]
  rows: TimelineRow[]
  today: string
  windowStart: string
  homeWindow: string
}) {
  const cols = { ['--tl-days' as string]: days.length } as React.CSSProperties
  const step = 14

  return (
    <section className="adm-tl-wrap" id="timeline">
      <div className="adm-tl-head">
        <div>
          <h2>Jobs and crews</h2>
          <p className="adm-small adm-muted">
            {shortDate(windowStart)} – {shortDate(days[days.length - 1])}. Grey bar is the job, start to
            finish. Blocks under it are the crews booked there.
          </p>
        </div>
        <div className="adm-sched-nav">
          <Link className="adm-btn adm-btn-sm" href={`/admin?tl=${addDays(windowStart, -step)}#timeline`} scroll={false}>
            ‹ Earlier
          </Link>
          {windowStart !== homeWindow ? (
            <Link className="adm-btn adm-btn-sm" href="/admin#timeline" scroll={false}>
              Now
            </Link>
          ) : null}
          <Link className="adm-btn adm-btn-sm" href={`/admin?tl=${addDays(windowStart, step)}#timeline`} scroll={false}>
            Later ›
          </Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="adm-empty">No active or upcoming jobs.</div>
      ) : (
        <TimelineScroll className="adm-tl" style={cols}>
          <div className="adm-tl-line adm-tl-dates">
            <div className="adm-tl-label" />
            {days.map((day, i) => (
              <div key={day} className={dayClass(day, today, 'adm-tl-date')} style={{ gridColumn: i + 2 }}>
                {i === 0 || day.endsWith('-01') || weekdayOf(day) === 1 ? (
                  <span className="adm-tl-month">{shortDate(day)}</span>
                ) : null}
                <span>{LETTERS[weekdayOf(day)]}</span>
              </div>
            ))}
          </div>

          {rows.map((row) => (
            <div key={row.job.id} className="adm-tl-job">
              <div className="adm-tl-line">
                <Link href={`/admin/jobs/${row.job.id}`} className="adm-tl-label adm-tl-jobname">
                  <strong>{row.job.name}</strong>
                  <small>
                    {row.undated
                      ? 'No start or finish date'
                      : `${shortDate(row.job.start_date!)} – ${shortDate(row.job.end_date!)}`}
                  </small>
                </Link>
                <Background days={days} today={today} />
                {row.bar ? (
                  <div
                    className={[
                      'adm-tl-bar',
                      row.bar.startsBefore ? 'adm-tl-cut-left' : '',
                      row.bar.endsAfter ? 'adm-tl-cut-right' : '',
                    ].join(' ')}
                    style={{ gridColumn: `${row.bar.from + 2} / ${row.bar.to + 3}` }}
                    title={`${row.job.name}: ${row.job.start_date} to ${row.job.end_date}`}
                  />
                ) : null}
              </div>

              {row.lanes.map((lane) => (
                <div key={lane.crewId} className="adm-tl-line adm-tl-lane">
                  <div className="adm-tl-label adm-tl-crew">{lane.crewName}</div>
                  <Background days={days} today={today} />
                  {lane.blocks.map((block) => (
                    <div
                      key={block.from}
                      className={block.outside ? 'adm-tl-block adm-tl-block-out' : 'adm-tl-block'}
                      style={{ gridColumn: `${block.from + 2} / ${block.to + 3}` }}
                      title={`${lane.crewName}: ${days[block.from]}${block.to > block.from ? ` to ${days[block.to]}` : ''}${block.outside ? ' (outside the job dates)' : ''}`}
                    >
                    </div>
                  ))}
                </div>
              ))}

              {row.lanes.length === 0 || row.outsideDays > 0 || row.openWeekdays > 0 ? (
                <div className="adm-tl-flags">
                  {row.outsideDays > 0 ? (
                    <span className="adm-badge adm-badge-bad">
                      {row.outsideDays} crew {row.outsideDays === 1 ? 'day' : 'days'} outside the job dates
                    </span>
                  ) : null}
                  {row.lanes.length === 0 ? (
                    <span className="adm-badge adm-badge-warn">No crew booked in these weeks</span>
                  ) : row.openWeekdays > 0 ? (
                    <span className="adm-badge adm-badge-warn">
                      {row.openWeekdays} {row.openWeekdays === 1 ? 'weekday' : 'weekdays'} with no crew
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </TimelineScroll>
      )}
      <p className="adm-small adm-muted adm-mt">
        Book or move crews on the <Link href="/admin/schedule">Schedule</Link>. Change job dates on the job itself.
      </p>
    </section>
  )
}

function dayClass(day: string, today: string, base: string) {
  const wd = weekdayOf(day)
  return [base, wd === 0 || wd === 6 ? 'adm-tl-weekend' : '', wd === 1 ? 'adm-tl-monday' : '', day === today ? 'adm-tl-today' : '']
    .filter(Boolean)
    .join(' ')
}

function Background({ days, today }: { days: string[]; today: string }) {
  return (
    <>
      {days.map((day, i) => (
        <div key={day} className={dayClass(day, today, 'adm-tl-cell')} style={{ gridColumn: i + 2 }} />
      ))}
    </>
  )
}
