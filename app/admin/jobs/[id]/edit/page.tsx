import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireOffice } from '@/lib/admin/auth'
import { jobDeleteCounts } from '@/lib/admin/job-delete'
import { JOB_COLUMNS, type Crew, type Job } from '@/lib/admin/types'
import { createClient } from '@/lib/supabase/server'
import { readScope } from '@/lib/admin/job-scope'
import JobForm, { type CrewOption } from '../../../_components/JobForm'
import { updateJob } from '../../actions'
import DeleteJob from '../DeleteJob'

type Search = Record<string, string | string[] | undefined>

export default async function EditJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Search>
}) {
  await requireOffice()
  const { id } = await params
  const search = await searchParams
  const error = Array.isArray(search.error) ? search.error[0] : search.error

  const supabase = await createClient()
  const { data: job } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('id', id)
    .maybeSingle<Job>()

  if (!job) notFound()

  // Active crews, plus the job's own crew if it has since been retired — otherwise
  // the select would fall back to "No crew yet" and a save would silently clear it.
  const { data: crewRows } = await supabase.from('crews').select('id, name, active').order('name')
  const crews: CrewOption[] = ((crewRows ?? []) as Pick<Crew, 'id' | 'name' | 'active'>[])
    .filter((crew) => crew.active || crew.id === job.crew_id)
    .map(({ id, name }) => ({ id, name }))
  const deleteCounts = await jobDeleteCounts(supabase, job.id)
  const { scope } = await readScope(supabase, job.id)

  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Edit job</h1>
          <p>{job.name}</p>
        </div>
        <Link href={`/admin/jobs/${job.id}`} className="adm-btn adm-btn-sm">
          Cancel
        </Link>
      </div>

      <JobForm
        scope={scope}
        action={updateJob}
        job={job}
        crews={crews}
        error={error}
        submitLabel="Save changes"
      />

      {/* Delete lives here too (Dave, Dec 17), set apart below the save. */}
      <div className="adm-card adm-danger-zone adm-mt-lg">
        <h2>Delete this job</h2>
        <p className="adm-small adm-muted adm-mb">
          Takes the job and its crew bookings off the calendar for good. You&apos;ll see what goes with it before
          anything is deleted.
        </p>
        <DeleteJob
          jobId={job.id}
          jobName={job.name}
          counts={deleteCounts}
          label="Delete job"
          className="adm-btn adm-btn-danger"
        />
      </div>
    </>
  )
}
