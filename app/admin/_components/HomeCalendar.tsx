import Link from 'next/link'
import { agenda, layoutWeeks, weekdayIso, type CalItem } from '@/lib/admin/calendar'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Calendar colours for crews, in the order crews first show up. No reds:
 *  red stripes mean "booked outside the job dates". */
const CREW_COLORS = ['#039be5', '#33b679', '#8e24aa', '#3f51b5', '#f09300', '#0b8043', '#7986cb', '#616161']

function short(iso: string) {
  const [, m, d] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}`
}

/**
 * Home page calendar (Dave, Dec 14): the next 30 days, laid out like Google
 * Calendar's month view on a laptop and like its schedule list on a phone.
 * Click a day to schedule on it (CalendarScheduler wraps this).
 * Grey bars are job durations; each job's crews sit on the rows right under
 * its bar (Dave, Dec 15: "see the duration of the job, and then the team
 * next to the job").
 */
export default function HomeCalendar({
  days,
  windowDays,
  items,
  today,
}: {
  /** whole weeks, Sunday to Saturday, covering the window */
  days: string[]
  /** the 30 days that matter, today first */
  windowDays: string[]
  items: CalItem[]
  today: string
}) {
  const colorOf = new Map<string, string>()
  for (const item of items) {
    if (item.kind === 'crew' && !colorOf.has(item.colorKey)) {
      colorOf.set(item.colorKey, CREW_COLORS[colorOf.size % CREW_COLORS.length])
    }
  }
  const inWindow = new Set(windowDays)
  const weeks = layoutWeeks(days, items)
  const list = agenda(days, items, windowDays)
  const outsideCount = items.filter((i) => i.outside).length

  return (
    <section className="adm-cal-wrap" id="calendar">
      <div className="adm-cal-head">
        <div>
          <h2 className="adm-section-title">Next 30 days</h2>
          <p className="adm-small adm-muted">
            {short(windowDays[0])} – {short(windowDays[windowDays.length - 1])} · rolls forward every day
          </p>
        </div>
        <button type="button" className="adm-btn adm-btn-primary adm-btn-sm adm-cal-add" data-schedule-day={today}>
          + Schedule
        </button>
        <ul className="adm-cal-legend">
          <li><span className="adm-cal-key adm-cal-key-job" /> Job, start to finish</li>
          <li><span className="adm-cal-key adm-cal-key-crew" /> Crews on that job, right under it</li>
          <li><span className="adm-cal-key adm-cal-key-out" /> Crew outside the job dates</li>
        </ul>
      </div>

      {outsideCount > 0 ? (
        <div className="adm-note adm-note-bad adm-mb">
          {outsideCount === 1 ? 'One crew booking falls' : `${outsideCount} crew bookings fall`}{' '}
          outside the job&apos;s start and finish dates. They show with red stripes.
        </div>
      ) : null}

      {/* Laptop: month grid */}
      <div className="adm-cal">
        <div className="adm-cal-dow">
          {WEEKDAYS.map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            key={week.days[0]}
            className="adm-cal-week"
            style={{ gridTemplateRows: `28px repeat(${week.lanes}, 24px) minmax(14px, 1fr)` }}
          >
            {week.days.map((day, c) => {
              const [, m, d] = day.split('-').map(Number)
              return (
                <div
                  key={day}
                  className={[
                    'adm-cal-day',
                    inWindow.has(day) ? '' : 'adm-cal-day-off',
                    day === today ? 'adm-cal-day-today' : '',
                  ].join(' ')}
                  style={{ gridColumn: c + 1 }}
                  data-schedule-day={day}
                  role="button"
                  tabIndex={0}
                  aria-label={`Schedule on ${MONTHS[m - 1]} ${d}`}
                >
                  <span className="adm-cal-num">{d === 1 ? `${MONTHS[m - 1]} 1` : d}</span>
                  <span className="adm-cal-plus" aria-hidden="true">+</span>
                </div>
              )
            })}
            {week.boxes.map((box) => (
              <div
                key={`box-${box.group}`}
                className="adm-cal-box"
                aria-hidden="true"
                style={{ gridColumn: `${box.col + 1} / ${box.colEnd + 2}`, gridRow: `${box.lane + 2} / span ${box.height}` }}
              />
            ))}
            {week.segments.map((seg) => (
              <Bar
                key={`${seg.key}-${week.days[0]}`}
                item={seg}
                color={colorOf.get(seg.colorKey)}
                className={[
                  seg.continuesLeft ? 'adm-cal-cont-l' : '',
                  seg.continuesRight ? 'adm-cal-cont-r' : '',
                ].join(' ')}
                style={{ gridColumn: `${seg.col + 1} / ${seg.colEnd + 2}`, gridRow: seg.lane + 2 }}
              />
            ))}
          </div>
        ))}
      </div>

      {/* Phone: schedule list, days with nothing left out */}
      <div className="adm-cal-list">
        {list.length === 0 ? (
          <div className="adm-empty">Nothing scheduled in the next 30 days.</div>
        ) : (
          list.map(({ day, groups }) => {
            const [, m, d] = day.split('-').map(Number)
            return (
              <div key={day} className={day === today ? 'adm-cal-li adm-cal-li-today' : 'adm-cal-li'}>
                <div className="adm-cal-li-date">
                  <span className="adm-cal-li-num">{d}</span>
                  <span className="adm-cal-li-dow">{WEEKDAYS[weekdayIso(day)]}</span>
                  {d === 1 || day === list[0].day ? <span className="adm-cal-li-mon">{MONTHS[m - 1]}</span> : null}
                  <button type="button" className="adm-cal-li-add" data-schedule-day={day} aria-label={`Schedule on ${MONTHS[m - 1]} ${d}`}>
                    +
                  </button>
                </div>
                <div className="adm-cal-li-items">
                  {groups.map((g) => (
                    <div key={g.group} className="adm-cal-grp">
                      {g.job ? <Bar item={g.job} note={g.note} /> : null}
                      {g.crews.length > 0 ? (
                        <div className={g.job ? 'adm-cal-grp-crews' : 'adm-cal-grp-crews adm-cal-grp-crews-solo'}>
                          {g.crews.map(({ item, note }) => (
                            <Bar key={item.key} item={item} color={colorOf.get(item.colorKey)} note={note} />
                          ))}
                        </div>
                      ) : g.job && !g.job.undated ? (
                        <div className="adm-cal-grp-none">No crew booked</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            )
          })
        )}
      </div>

      <p className="adm-small adm-muted adm-mt">
        Click any day to book a crew or set a job&apos;s dates. Move or remove a booking on the{' '}
        <Link href="/admin/schedule">Schedule</Link>.
      </p>
    </section>
  )
}

function Bar({
  item,
  color,
  note,
  className = '',
  style,
}: {
  item: CalItem
  color?: string
  note?: string | null
  className?: string
  style?: React.CSSProperties
}) {
  const classes = [
    'adm-cal-bar',
    item.kind === 'job' ? 'adm-cal-bar-job' : 'adm-cal-bar-crew',
    item.outside ? 'adm-cal-bar-out' : '',
    item.undated ? 'adm-cal-bar-undated' : '',
    className,
  ].join(' ')
  const barStyle = { ...style, ...(item.kind === 'crew' && !item.outside ? { background: color } : {}) }
  const body = (
    <>
      <span className="adm-cal-bar-label">{item.label}</span>
      {item.kind === 'job' && !note ? (
        <span className="adm-cal-bar-note">
          {item.undated ? 'no dates set' : item.start && item.end ? `${short(item.start)} – ${short(item.end)}` : null}
        </span>
      ) : null}
      {note ? <span className="adm-cal-bar-note">{note}</span> : null}
    </>
  )
  const title = item.outside
    ? `${item.label} (outside the job dates)`
    : item.undated
      ? `${item.label}: no start or finish set yet`
      : item.label
  return item.jobId ? (
    <Link href={`/admin/jobs/${item.jobId}`} className={classes} style={barStyle} title={title}>
      {body}
    </Link>
  ) : (
    <span className={classes} style={barStyle} title={title}>
      {body}
    </span>
  )
}
