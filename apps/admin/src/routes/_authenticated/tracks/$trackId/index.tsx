import { Link, createFileRoute } from '@tanstack/react-router'

import { getTrack } from '@/server/tracks/get-track'
import { listTrackUnits } from '@/server/tracks/list-track-units'

export const Route = createFileRoute('/_authenticated/tracks/$trackId/')({
  loader: async ({ params }) => {
    const track = await getTrack({ data: { trackId: params.trackId } })
    // An unknown or foreign track shows the not-found state, so the
    // units call is not needed for it.
    if (track.status !== 'ok') {
      return { track, units: null }
    }
    const units = await listTrackUnits({ data: { trackId: params.trackId } })
    return { track, units }
  },
  component: TrackDetail,
})

function TrackDetail() {
  const { track, units } = Route.useLoaderData()

  if (track.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Track not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The track does not exist, was deleted, or belongs to another user.
        </p>
      </div>
    )
  }

  if (track.status === 'error') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Track</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the track. Try again.
        </p>
      </div>
    )
  }

  // A failed unit list shows its own message. It must not read as an
  // empty track.
  if (units == null) {
    return (
      <div className="p-8">
        <h1 className="mb-4 text-4xl font-bold">{track.track.title}</h1>
        <p className="text-sm text-destructive">
          Could not load the units. Try again.
        </p>
      </div>
    )
  }

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">{track.track.title}</h1>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Position</th>
            <th className="border-b px-4 py-2">Title</th>
          </tr>
        </thead>
        <tbody>
          {units.units.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={2}>
                No units in this track yet.
              </td>
            </tr>
          ) : (
            units.units.map((unit) => (
              <tr key={unit.id} className="border-b">
                <td className="px-4 py-2">{unit.trackPosition}</td>
                <td className="px-4 py-2">
                  <Link
                    to="/units/$unitId"
                    params={{ unitId: unit.id }}
                    className="hover:underline"
                  >
                    {unit.title}
                  </Link>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
