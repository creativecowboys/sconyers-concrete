import Link from 'next/link'
import { agenda, layoutWeeks, weekdayIso, type CalItem } from '@/lib/admin/calendar'
import { rainBackground } from '@/lib/admin/rain'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Calendar colours for crews, in the order crews first show up. No reds. */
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
  readOnly = false,
  rainAll = [],
}: {
  /** whole weeks, Sunday to Saturday, covering the window */
  days: string[]
  /** the 30 days that matter, today first */
  windowDays: string[]
  items: CalItem[]
  today: string
  /** Crew logins (Dave, Dec 17): look only. No scheduling, no links into jobs. */
  readOnly?: boolean
  /** days rained out for every job (Dave, Dec 17) */
  rainAll?: string[]
}) {
  const rainDay = new Set(rainAll)
  const colorOf = new Map<string, string>()
  for (const item of items) {
    if (item.kind === 'crew' && !colorOf.has(item.colorKey)) {
      colorOf.set(item.colorKey, CREW_COLORS[colorOf.size % CREW_COLORS.length])
    }
  }
  const inWindow = new Set(windowDays)
  const weeks = layoutWeeks(days, items)
  const list = agenda(days, items, windowDays)

  return (
    <section className={readOnly ? 'adm-cal-wrap adm-cal-ro' : 'adm-cal-wrap'} id="calendar">
      <div className="adm-cal-head">
        <div>
          <h2 className="adm-section-title">Next 30 days</h2>
          <p className="adm-small adm-muted">
            {short(windowDays[0])} – {short(windowDays[windowDays.length - 1])}
          </p>
        </div>
        {readOnly ? null : (
          <button type="button" className="adm-btn adm-btn-primary adm-btn-sm adm-cal-add" data-schedule-day={today}>
            + Schedule
          </button>
        )}
        <ul className="adm-cal-legend">
          <li><span className="adm-cal-key adm-cal-key-job" /> Job, start to finish</li>
          <li><span className="adm-cal-key adm-cal-key-crew" /> Crews on that job, right under it</li>
          <li><span className="adm-cal-key adm-cal-key-rain" /> Rain day</li>
        </ul>
      </div>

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
            style={{ gridTemplateRows: `1.75rem repeat(${week.lanes}, 1.5rem) minmax(0.875rem, 1fr)` }}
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
                    rainDay.has(day) ? 'adm-cal-day-rain' : '',
                  ].join(' ')}
                  style={{ gridColumn: c + 1 }}
                  data-schedule-day={readOnly ? undefined : day}
                  role={readOnly ? undefined : 'button'}
                  tabIndex={readOnly ? undefined : 0}
                  aria-label={readOnly ? undefined : `Schedule on ${MONTHS[m - 1]} ${d}`}
                >
                  <span className="adm-cal-num">{d === 1 ? `${MONTHS[m - 1]} 1` : d}</span>
                  {rainDay.has(day) ? <span className="adm-cal-rain-tag">Rain</span> : null}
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
            {week.segments.map((seg) => {
              // Rain days paint their columns of the job's bar red.
              const rainCols: number[] = []
              if (seg.rain?.length) {
                for (let c = seg.col; c <= seg.colEnd; c++) if (seg.rain.includes(week.days[c])) rainCols.push(c - seg.col)
              }
              const rainBg = rainBackground(seg.colEnd - seg.col + 1, rainCols)
              return (
                <Bar
                  key={`${seg.key}-${week.days[0]}`}
                  item={seg}
                  link={!readOnly}
                  color={colorOf.get(seg.colorKey)}
                  className={[
                    seg.continuesLeft ? 'adm-cal-cont-l' : '',
                    seg.continuesRight ? 'adm-cal-cont-r' : '',
                    rainBg ? 'adm-cal-bar-hasrain' : '',
                  ].join(' ')}
                  style={{
                    gridColumn: `${seg.col + 1} / ${seg.colEnd + 2}`,
                    gridRow: seg.lane + 2,
                    ...(rainBg ? { backgroundImage: rainBg } : {}),
                  }}
                />
              )
            })}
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
                      {g.job ? (
                        g.job.rain?.includes(day) ? (
                          <Bar item={g.job} note="Rain day" link={!readOnly} className="adm-cal-bar-rain" />
                        ) : (
                          <Bar item={g.job} note={g.note} link={!readOnly} />
                        )
                      ) : null}
                      {g.crews.length > 0 ? (
                        <div className={g.job ? 'adm-cal-grp-crews' : 'adm-cal-grp-crews adm-cal-grp-crews-solo'}>
                          {g.crews.map((item) => (
                            <Bar key={item.key} item={item} link={!readOnly} color={colorOf.get(item.colorKey)} />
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

      {readOnly ? null : (
        <p className="adm-small adm-muted adm-mt">
          Click any day to book a crew or set a job&apos;s dates. Move or remove a booking on the{' '}
          <Link href="/admin/schedule">Schedule</Link>.
        </p>
      )}
    </section>
  )
}

function Bar({
  item,
  color,
  note,
  link = true,
  className = '',
  style,
}: {
  item: CalItem
  /** false on a crew login: the job page is office only */
  link?: boolean
  color?: string
  note?: string | null
  className?: string
  style?: React.CSSProperties
}) {
  const classes = [
    'adm-cal-bar',
    item.kind === 'job' ? 'adm-cal-bar-job' : 'adm-cal-bar-crew',
    item.undated ? 'adm-cal-bar-undated' : '',
    className,
  ].join(' ')
  const barStyle = { ...style, ...(item.kind === 'crew' ? { background: color } : {}) }
  const body = (
    <>
      <span className="adm-cal-bar-label">{item.label}</span>
      {/* No date range beside the job name (Dave, Dec 17): the bar shows it. */}
      {item.kind === 'job' && !note && item.undated ? <span className="adm-cal-bar-note">no dates set</span> : null}
      {note ? <span className="adm-cal-bar-note">{note}</span> : null}
      {item.offBy ? <span className="adm-cal-bar-note">({item.offBy})</span> : null}
    </>
  )
  const rainNote = item.rain?.length
    ? ` · Rain ${item.rain.length === 1 ? 'day' : 'days'}: ${item.rain.map(short).join(', ')}`
    : ''
  const baseTitle = item.undated
    ? `${item.label}: no start or finish set yet`
    : item.offBy
      ? item.kind === 'job'
        ? `${item.label}: the crews finish ${item.offBy.replace(/ (over|under)$/, (m) => (m === ' over' ? ' after' : ' before'))} the job's finish`
        : `${item.label}: ${item.offBy} the job's finish`
      : item.label
  const title = baseTitle + rainNote
  return item.jobId && link ? (
    <Link href={`/admin/jobs/${item.jobId}`} className={classes} style={barStyle} title={title}>
      {body}
    </Link>
  ) : (
    <span className={classes} style={barStyle} title={title}>
      {body}
    </span>
  )
}
