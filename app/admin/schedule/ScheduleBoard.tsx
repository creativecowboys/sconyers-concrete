import Link from 'next/link'
import {
  addDays,
  dayName,
  daysCovered,
  mondayOf,
  shortDate,
  weekDates,
  weekLabel,
  weekdayOf,
} from '@/lib/admin/week'

export type BoardCrew = { id: string; name: string }

export type BoardEvent = {
  id: string
  crew_id: string
  job_id: string | null
  title: string
  location: string | null
  starts_on: string
  ends_on: string | null
  start_time: string | null
  jobs: { name: string } | null
}

type Entry = {
  key: string
  label: string
  jobId: string | null
  location: string | null
  time: string | null
}
/** Soft colours handed out to jobs in the order they first appear this week,
 *  so two jobs never share one until there are more than eight on the board. */
const JOB_TONES = 8

/** "07:00:00" → "7a", "13:30:00" → "1:30p". */
function shortClock(time: string | null) {
  if (!time) return null
  const [h, m] = time.split(':').map(Number)
  const twelve = h % 12 === 0 ? 12 : h % 12
  return `${twelve}${m ? `:${String(m).padStart(2, '0')}` : ''}${h >= 12 ? 'p' : 'a'}`
}

/** The week board: rendered by page.tsx from the database. */
export default function ScheduleBoard({
  crews: crewList,
  events: eventList,
  monday,
  today,
}: {
  crews: BoardCrew[]
  events: BoardEvent[]
  monday: string
  today: string
}) {
  const sunday = addDays(monday, 6)
  const allDays = weekDates(monday)

  const tones = new Map<string, number>()
  for (const event of eventList) {
    if (event.job_id && !tones.has(event.job_id)) tones.set(event.job_id, tones.size % JOB_TONES)
  }
  const toneFor = (jobId: string | null) =>
    jobId ? `adm-sched-chip-t${tones.get(jobId) ?? 0}` : 'adm-sched-chip-none'

  // crew → day → entries
  const grid = new Map<string, Map<string, Entry[]>>()
  for (const event of eventList) {
    for (const day of daysCovered(event.starts_on, event.ends_on, allDays)) {
      const byDay = grid.get(event.crew_id) ?? new Map<string, Entry[]>()
      const list = byDay.get(day) ?? []
      list.push({
        key: `${event.id}-${day}`,
        label: event.jobs?.name ?? event.title,
        jobId: event.job_id,
        location: event.location,
        time: shortClock(event.start_time),
      })
      byDay.set(day, list)
      grid.set(event.crew_id, byDay)
    }
  }

  // Saturday always shows (concrete crews work it). Sunday only when somebody
  // is actually on the board that day.
  const sundayUsed = [...grid.values()].some((byDay) => byDay.has(sunday))
  const days = sundayUsed ? allDays : allDays.slice(0, 6)

  const entriesFor = (crewId: string, day: string) => grid.get(crewId)?.get(day) ?? []
  const addHref = (crewId: string, day: string) =>
    `/admin/crews?crew=${crewId}&on=${day}&back=${monday}#add`

  // Phone: start at today when today is in this week.
  const phoneDays = days.includes(today) ? [...days.slice(days.indexOf(today)), ...days.slice(0, days.indexOf(today))] : days

  const thisWeek = mondayOf(today)

  return (
    <>
      <div className="adm-page-head">
        <div>
          <p className="adm-eyebrow">Crew schedule</p>
          <h1>{weekLabel(monday)}</h1>
          <p>
            Who is where, every day this week. Tap a job to open it, or the + in
            an empty day to put a crew there. Jobs with a crew and start and
            finish dates fill in on their own.
          </p>
        </div>
        <div className="adm-sched-nav">
          <Link className="adm-btn adm-btn-sm" href={`/admin/schedule?week=${addDays(monday, -7)}`} aria-label="Previous week">
            ‹ Prev
          </Link>
          {monday !== thisWeek ? (
            <Link className="adm-btn adm-btn-sm" href="/admin/schedule">
              This week
            </Link>
          ) : null}
          <Link className="adm-btn adm-btn-sm" href={`/admin/schedule?week=${addDays(monday, 7)}`} aria-label="Next week">
            Next ›
          </Link>
        </div>
      </div>

      {crewList.length === 0 ? (
        <div className="adm-empty">
          No crews yet. <Link href="/admin/crews">Add a crew</Link> and it shows up here.
        </div>
      ) : (
        <>
          {/* Laptop: crews down the side, days across the top. */}
          <div className="adm-sched-board" role="table" aria-label={`Crew schedule, ${weekLabel(monday)}`}>
            <div
              className="adm-sched-grid"
              style={{ gridTemplateColumns: `minmax(7.5rem, 0.8fr) repeat(${days.length}, minmax(0, 1fr))` }}
            >
              <div className="adm-sched-corner" role="columnheader">Crew</div>
              {days.map((day) => (
                <div
                  key={day}
                  role="columnheader"
                  className={day === today ? 'adm-sched-day adm-sched-today' : 'adm-sched-day'}
                >
                  <strong>{dayName(day)}</strong> {shortDate(day)}
                </div>
              ))}

              {crewList.map((crew) => (
                <div key={crew.id} className="adm-sched-row" role="row">
                  <div className="adm-sched-crew" role="rowheader">{crew.name}</div>
                  {days.map((day) => {
                    const entries = entriesFor(crew.id, day)
                    const weekend = weekdayOf(day) === 0 || weekdayOf(day) === 6
                    return (
                      <div
                        key={day}
                        role="cell"
                        className={[
                          'adm-sched-cell',
                          day === today ? 'adm-sched-today' : '',
                          weekend ? 'adm-sched-weekend' : '',
                        ].join(' ')}
                      >
                        {entries.map((entry) => (
                          <Chip key={entry.key} entry={entry} tone={toneFor(entry.jobId)} />
                        ))}
                        <Link
                          href={addHref(crew.id, day)}
                          className="adm-sched-add"
                          aria-label={`Put ${crew.name} on a job ${dayName(day)} ${shortDate(day)}`}
                        >
                          +
                        </Link>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Phone: one card per day, today first. */}
          <div className="adm-sched-days">
            {phoneDays.map((day) => {
              const busy = crewList.filter((crew) => entriesFor(crew.id, day).length > 0)
              const idle = crewList.filter((crew) => entriesFor(crew.id, day).length === 0)
              return (
                <section key={day} className={day === today ? 'adm-card adm-sched-daycard adm-sched-today' : 'adm-card adm-sched-daycard'}>
                  <h2>
                    {day === today ? 'Today · ' : ''}
                    {dayName(day)} {shortDate(day)}
                  </h2>
                  {busy.length === 0 ? (
                    <p className="adm-small adm-muted">Nobody on the board.</p>
                  ) : (
                    <ul className="adm-sched-daylist">
                      {busy.map((crew) => (
                        <li key={crew.id}>
                          <span className="adm-sched-daycrew">{crew.name}</span>
                          <span className="adm-sched-daychips">
                            {entriesFor(crew.id, day).map((entry) => (
                              <Chip key={entry.key} entry={entry} tone={toneFor(entry.jobId)} />
                            ))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {idle.length > 0 ? (
                    <p className="adm-small adm-muted adm-mt">
                      Open: {idle.map((crew, i) => (
                        <span key={crew.id}>
                          {i > 0 ? ', ' : ''}
                          <Link href={addHref(crew.id, day)}>{crew.name}</Link>
                        </span>
                      ))}
                    </p>
                  ) : null}
                </section>
              )
            })}
          </div>
        </>
      )}

      <p className="adm-small adm-muted adm-mt-lg">
        Crew calendar links, removing entries and adding crews are on{' '}
        <Link href="/admin/crews">Crews</Link>.
      </p>
    </>
  )
}

function Chip({ entry, tone }: { entry: Entry; tone: string }) {
  const title = [entry.label, entry.time, entry.location].filter(Boolean).join(' · ')
  const body = (
    <>
      <span className="adm-sched-chip-name">{entry.label}</span>
      {entry.time ? <span className="adm-sched-chip-time">{entry.time}</span> : null}
    </>
  )
  const className = `adm-sched-chip ${tone}`
  return entry.jobId ? (
    <Link href={`/admin/jobs/${entry.jobId}`} className={className} title={title}>
      {body}
    </Link>
  ) : (
    <span className={className} title={title}>
      {body}
    </span>
  )
}
