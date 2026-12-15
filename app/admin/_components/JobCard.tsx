import Link from 'next/link'
import { JOB_STATUS_LABELS, JOB_TYPE_LABELS, type Job } from '@/lib/admin/types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function short(iso: string) {
  const [, m, d] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}`
}

function dayNum(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

/**
 * Where the job sits in time, for the strip at the bottom of the card:
 * a fill for how far through its dates today is, and a plain-words line.
 */
function timeline(job: Job, today: string) {
  if (!job.start_date || !job.end_date) {
    return { share: null, text: job.start_date ? `Starts ${short(job.start_date)} · no finish set` : 'No dates set yet' }
  }
  const s = dayNum(job.start_date)
  const e = dayNum(job.end_date)
  const t = dayNum(today)
  const total = e - s + 1
  const range = `${short(job.start_date)} – ${short(job.end_date)}`
  if (t < s) {
    const n = s - t
    return { share: 0, text: `${range} · starts ${n === 1 ? 'tomorrow' : `in ${n} days`}` }
  }
  if (t > e) return { share: 1, text: `${range} · ${job.status === 'complete' ? 'finished' : 'past its finish date'}` }
  return { share: (t - s + 1) / total, text: `${range} · day ${t - s + 1} of ${total}` }
}

/**
 * A job as a big card (Dave, Dec 15: "lets make the jobs like big cards that
 * look nice"). The colour down the left side is the status, so a page of them
 * sorts itself by eye.
 */
export default function JobCard({ job, crewName, today }: { job: Job; crewName: string | null; today: string }) {
  const place = [job.city, job.county && `${job.county} County`].filter(Boolean).join(', ')
  const time = timeline(job, today)
  const late = job.status !== 'complete' && job.end_date !== null && job.end_date < today

  return (
    <Link href={`/admin/jobs/${job.id}`} className={`adm-jobcard adm-jobcard-${job.status}`}>
      <div className="adm-jobcard-top">
        <span className={`adm-jobcard-status adm-jobcard-status-${job.status}`}>{JOB_STATUS_LABELS[job.status]}</span>
        <span className="adm-badge">{JOB_TYPE_LABELS[job.job_type]}</span>
      </div>

      <h3 className="adm-jobcard-name">{job.name}</h3>
      <p className="adm-jobcard-client">{job.client_name ?? 'No contractor on file'}</p>

      <dl className="adm-jobcard-facts">
        <div>
          <dt>Where</dt>
          <dd>{place || job.address || '—'}</dd>
        </div>
        <div>
          <dt>Crew</dt>
          <dd>{crewName ? <span className="adm-jobcard-crew">{crewName}</span> : <span className="adm-muted">None yet</span>}</dd>
        </div>
      </dl>

      <div className="adm-jobcard-time">
        {time.share !== null ? (
          <div className={late ? 'adm-jobcard-track adm-jobcard-track-late' : 'adm-jobcard-track'}>
            <span style={{ width: `${Math.round(time.share * 100)}%` }} />
          </div>
        ) : null}
        <span className={late ? 'adm-jobcard-when adm-jobcard-when-late' : 'adm-jobcard-when'}>{time.text}</span>
      </div>
    </Link>
  )
}
