import type { Metadata } from 'next'
import { requireProfile } from '@/lib/admin/auth'
import { signDocumentUrls } from '@/lib/admin/docs-server'
import type { DocumentRow } from '@/lib/admin/types'
import { createClient } from '@/lib/supabase/server'
import { crewScope, docsFilter } from '@/lib/admin/crew-scope'
import DocRow from '../_components/DocRow'
import SubmitButton from '../_components/SubmitButton'
import DocUploadForm from './DocUploadForm'
import { deleteDocument } from './actions'

export const metadata: Metadata = {
  title: { absolute: 'Docs — Sconyers Staff Admin' },
}

const PAGE_SIZE = 200

export default async function DocsPage() {
  // Everyone signed in sees the whole folder and can add to it. Deleting is
  // the one thing limited to the office, in the UI and in RLS both.
  const profile = await requireProfile()
  const office = profile.role === 'office'

  const supabase = await createClient()
  // Crew logins see shared files and their own jobs' drawings (Dave, Dec 17).
  const scope = await crewScope(supabase, profile)
  const filter = docsFilter(scope)
  const query = () =>
    supabase.from('documents').select('*').order('created_at', { ascending: false }).limit(PAGE_SIZE)
  let result = filter ? await query().or(filter) : await query()
  // documents.job_id needs the Dec 17 database update; until then every file
  // is shared, as before.
  if (filter && result.error) result = await query()
  const { data, error } = result

  // Jobs a drawing can be filed under: open jobs for the office, the crew's
  // own jobs for a crew login.
  let jobQuery = supabase
    .from('jobs')
    .select('id, name')
    .in('status', ['bidding', 'upcoming', 'active', 'on_hold'])
    .order('name')
  if (scope) jobQuery = jobQuery.in('id', scope.jobIds.length ? scope.jobIds : ['00000000-0000-0000-0000-000000000000'])
  const { data: jobRows } = await jobQuery.limit(300)
  const jobOptions = (jobRows ?? []) as { id: string; name: string }[]

  const docs = (data ?? []) as DocumentRow[]
  // Names for the jobs the listed drawings belong to, finished jobs included.
  const docJobIds = [...new Set(docs.map((d) => d.job_id).filter((id): id is string => Boolean(id)))]
  const { data: docJobs } = docJobIds.length
    ? await supabase.from('jobs').select('id, name').in('id', docJobIds)
    : { data: [] }
  const jobName = new Map(((docJobs ?? []) as { id: string; name: string }[]).map((j) => [j.id, j.name]))
  const signed = await signDocumentUrls(supabase, docs)

  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Docs</h1>
          <p>
            {office
              ? 'A shared folder for the office and the crews: QR codes, forms, drawings. Pick a job for a drawing and only the crews on that job see it. With no job, everyone signed in sees it.'
              : 'Drawings for your jobs, plus the shared files: QR codes, forms, anything worth having on a phone.'}
          </p>
        </div>
      </div>

      <h2 className="adm-mb">Upload a document</h2>
      <DocUploadForm profileId={profile.id} jobs={jobOptions} />

      <h2 className="adm-mt-lg adm-mb">On file</h2>

      {error ? (
        <div className="adm-note adm-note-bad">
          <strong>Could not load the folder.</strong> {error.message}
        </div>
      ) : docs.length === 0 ? (
        <div className="adm-empty">Nothing here yet. Upload a document.</div>
      ) : (
        <>
          <p className="adm-small adm-muted adm-mb">
            {docs.length === PAGE_SIZE
              ? `Showing the newest ${PAGE_SIZE}.`
              : `${docs.length} document${docs.length === 1 ? '' : 's'}, newest first. Tap one to open it.`}
          </p>

          <div className="adm-stack">
            {docs.map((doc) => (
              <div key={doc.id} className={office ? 'adm-doc adm-doc-office' : 'adm-doc'}>
                <DocRow doc={doc} url={signed[doc.storage_path]} jobName={doc.job_id ? jobName.get(doc.job_id) : null} />
                {office ? (
                  <form action={deleteDocument} className="adm-doc-delete">
                    <input type="hidden" name="id" value={doc.id} />
                    <input type="hidden" name="storage_path" value={doc.storage_path} />
                    <SubmitButton
                      className="adm-btn"
                      pendingLabel="Deleting…"
                      confirm={`Delete "${doc.title}"? It cannot be undone.`}
                    >
                      Delete
                    </SubmitButton>
                  </form>
                ) : null}
              </div>
            ))}
          </div>

          {office ? (
            <p className="adm-small adm-muted adm-mt">
              Deleting removes the file for good. Office only.
            </p>
          ) : null}
        </>
      )}
    </>
  )
}
