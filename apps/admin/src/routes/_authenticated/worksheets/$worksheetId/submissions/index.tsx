import { Link, createFileRoute } from '@tanstack/react-router'

import { StatusPage } from '@/components/ui/status-page'
import { isoDatePrefix } from '@/lib/date'
import { getWorksheet } from '@/server/worksheets/get-worksheet'
import type { Submission } from '@/server/submissions/list-submissions'
import { listSubmissions } from '@/server/submissions/list-submissions'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/submissions/',
)({
  head: () => ({ meta: [pageTitle('Submissions')] }),
  loader: async ({ params }) => {
    const worksheet = await getWorksheet({
      data: { worksheetId: params.worksheetId },
    })
    // An unknown or foreign worksheet shows the not-found state, so
    // the submissions call is not needed for it.
    if (worksheet.status !== 'ok') {
      return { worksheet, submissions: null }
    }
    const submissions = await listSubmissions({
      data: { worksheetId: params.worksheetId },
    })
    return { worksheet, submissions }
  },
  component: WorksheetSubmissions,
})

// The submitted date is a plain ISO prefix, like the created date of
// the worksheets table. An in-progress submission has none, so the
// cell shows a dash.
function submittedDate(submission: Submission) {
  return submission.submittedAt == null
    ? '-'
    : isoDatePrefix(submission.submittedAt)
}

function WorksheetSubmissions() {
  const { worksheetId } = Route.useParams()
  const { worksheet, submissions } = Route.useLoaderData()

  if (worksheet.status === 'not-found') {
    return (
      <StatusPage
        title="Worksheet not found"
        description="The worksheet does not exist, was deleted, or belongs to another user."
        status="not-found"
      >
        <Link to="/submissions" className="mt-2 inline-block text-sm underline">
          Back to submissions
        </Link>
      </StatusPage>
    )
  }

  if (worksheet.status === 'error') {
    return (
      <StatusPage
        title="Worksheet"
        description="Could not load the worksheet. Try again."
        status="error"
      >
        <Link to="/submissions" className="mt-2 inline-block text-sm underline">
          Back to submissions
        </Link>
      </StatusPage>
    )
  }

  const rows = submissions?.submissions ?? []

  return (
    <div className="p-8">
      <div className="mb-4">
        <h1 className="text-4xl font-bold">{worksheet.worksheet.title}</h1>
        <Link
          to="/worksheets/$worksheetId"
          params={{ worksheetId }}
          className="mt-2 inline-block text-sm underline"
        >
          Back to worksheet
        </Link>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Submitter</th>
            <th className="border-b px-4 py-2">Status</th>
            <th className="border-b px-4 py-2">Submitted</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={3}>
                No submissions yet.
              </td>
            </tr>
          ) : (
            rows.map((submission) => (
              <tr key={submission.id} className="border-b">
                <td className="px-4 py-2">
                  <Link
                    to="/worksheets/$worksheetId/submissions/$submissionId"
                    params={{
                      worksheetId,
                      submissionId: submission.id,
                    }}
                    className="hover:underline"
                  >
                    {submission.submitterName}
                  </Link>
                </td>
                <td className="px-4 py-2">{submission.status}</td>
                <td className="px-4 py-2">{submittedDate(submission)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
