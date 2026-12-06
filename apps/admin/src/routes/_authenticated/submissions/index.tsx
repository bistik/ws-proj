import { createFileRoute } from '@tanstack/react-router'

import type { Submission } from '#/lib/submissions'
import { listSubmissions } from '#/lib/submissions'

export const Route = createFileRoute('/_authenticated/submissions/')({
  loader: () => listSubmissions(),
  component: Submissions,
})

// The submitted date is a plain ISO prefix, like the created date of
// the worksheets table. An in-progress submission has none, so the
// cell shows a dash.
function submittedDate(submission: Submission) {
  return submission.submittedAt?.slice(0, 10) ?? '-'
}

function Submissions() {
  const data = Route.useLoaderData()
  const submissions = data?.submissions ?? []

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Submissions</h1>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Worksheet</th>
            <th className="border-b px-4 py-2">Submitter</th>
            <th className="border-b px-4 py-2">Status</th>
            <th className="border-b px-4 py-2">Submitted</th>
          </tr>
        </thead>
        <tbody>
          {submissions.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={4}>
                No submissions yet.
              </td>
            </tr>
          ) : (
            submissions.map((submission) => (
              <tr key={submission.id} className="border-b">
                <td className="px-4 py-2">{submission.worksheetTitle}</td>
                <td className="px-4 py-2">{submission.submitterName}</td>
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
