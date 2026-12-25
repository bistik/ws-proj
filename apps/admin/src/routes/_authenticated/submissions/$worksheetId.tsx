import { redirect, createFileRoute } from '@tanstack/react-router'

// The old submissions path moves under the worksheet path. Keep a
// redirect so existing bookmarks and links still open the list page.
export const Route = createFileRoute(
  '/_authenticated/submissions/$worksheetId',
)({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/worksheets/$worksheetId/submissions',
      params: { worksheetId: params.worksheetId },
    })
  },
})
