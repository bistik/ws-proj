import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'

import { isoDatePrefix } from '@/lib/date'
import type { Badge } from '@/server/badges/list-badges'
import { listBadges } from '@/server/badges/list-badges'
import { getBadgeSetting } from '@/server/badges/get-badge-setting'
import type { BadgeSetting } from '@/server/badges/get-badge-setting'
import { saveBadgeSetting } from '@/server/badges/save-badge-setting'
import { deleteBadge } from '@/server/badges/delete-badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/badges/')({
  head: () => ({ meta: [pageTitle('Badges')] }),
  // Page 1, up to 100 rows, newest first, plus the shared setting.
  loader: async () => {
    const [data, setting] = await Promise.all([
      listBadges({ data: { page: 1, limit: 100, order: 'desc' } }),
      getBadgeSetting(),
    ])
    return { data, setting }
  },
  component: Badges,
})

// One select of the shared badge setting. The label is the accessible
// name of the combobox.
function BadgePicker({
  id,
  label,
  value,
  badges,
  onChange,
}: {
  id: string
  label: string
  value: string
  badges: Badge[]
  onChange: (value: string) => void
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        name={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="rounded border bg-background px-3 py-2 text-sm"
      >
        <option value="">Select a badge</option>
        {badges.map((badge) => (
          <option key={badge.id} value={badge.id}>
            {badge.title}
          </option>
        ))}
      </select>
    </div>
  )
}

// The shared setting section. All worksheets use this setting for
// future completions.
function BadgeSettingSection({
  badges,
  initialSetting,
}: {
  badges: Badge[]
  initialSetting: BadgeSetting | null
}) {
  const [completionBadgeId, setCompletionBadgeId] = useState(
    initialSetting?.completionBadgeId ?? '',
  )
  const [silverBadgeId, setSilverBadgeId] = useState(
    initialSetting?.silverBadgeId ?? '',
  )
  const [goldBadgeId, setGoldBadgeId] = useState(
    initialSetting?.goldBadgeId ?? '',
  )
  const [saving, setSaving] = useState(false)

  const picks = [completionBadgeId, silverBadgeId, goldBadgeId]
  const picked = picks.filter((id) => id.length > 0)
  const duplicate = new Set(picked).size !== picked.length
  const allPicked = picked.length === 3
  const canSave = badges.length >= 3 && allPicked && !duplicate && !saving

  async function handleSave() {
    setSaving(true)
    try {
      const result = await saveBadgeSetting({
        data: {
          completionBadgeId,
          silverBadgeId,
          goldBadgeId,
        },
      })
      if (result.status === 'ok') {
        toast.success('Badge setting saved')
        setCompletionBadgeId(result.badgeSetting.completionBadgeId)
        setSilverBadgeId(result.badgeSetting.silverBadgeId)
        setGoldBadgeId(result.badgeSetting.goldBadgeId)
      } else {
        toast.error(result.message ?? 'Save badge setting failed. Try again.')
      }
    } catch (error) {
      console.error('save badge setting failed: the request threw', error)
      toast.error('Save badge setting failed. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-10 max-w-2xl">
      <h2 className="mb-2 text-2xl font-bold">Worksheet reward badges</h2>
      <p className="mb-4 text-sm text-neutral-600">
        This setting is shared by all worksheets and applies to future
        completions. Earned badges do not change.
      </p>
      {badges.length < 3 ? (
        <p className="mb-4 text-sm text-neutral-600">
          Add at least three badges to choose the shared reward badges.{' '}
          <Link to="/badges/new" className="underline">
            Create badge
          </Link>
        </p>
      ) : null}
      <div className="grid gap-4">
        <BadgePicker
          id="completion-badge"
          label="Completion badge"
          value={completionBadgeId}
          badges={badges}
          onChange={setCompletionBadgeId}
        />
        <BadgePicker
          id="silver-badge"
          label="Silver badge"
          value={silverBadgeId}
          badges={badges}
          onChange={setSilverBadgeId}
        />
        <BadgePicker
          id="gold-badge"
          label="Gold badge"
          value={goldBadgeId}
          badges={badges}
          onChange={setGoldBadgeId}
        />
        {duplicate ? (
          <p className="text-destructive text-sm">
            Each role must use a different badge.
          </p>
        ) : null}
        <div>
          <Button
            type="button"
            disabled={!canSave}
            onClick={() => void handleSave()}
          >
            Save setting
          </Button>
        </div>
      </div>
    </section>
  )
}

// One table row. The Actions menu holds the edit link, the view link,
// and the delete action.
function BadgeRow({ badge }: { badge: Badge }) {
  const router = useRouter()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  function openConfirm() {
    // Selecting the item already closes the menu.
    setConfirmOpen(true)
  }

  async function handleDelete(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    setDeleting(true)
    try {
      const result = await deleteBadge({ data: { badgeId: badge.id } })
      setConfirmOpen(false)
      setDeleting(false)
      if (result.status === 'ok') {
        toast.success('Badge deleted')
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Delete badge failed. Try again.')
    } catch (error) {
      console.error('delete badge failed: the request threw', error)
      setConfirmOpen(false)
      setDeleting(false)
      toast.error('Delete badge failed. Try again.')
    }
  }

  return (
    <tr className="border-b">
      <td className="px-4 py-2">
        <Link
          to="/badges/$badgeId"
          params={{ badgeId: badge.id }}
          className="hover:underline"
        >
          {badge.title}
        </Link>
      </td>
      <td className="px-4 py-2">
        <Link
          to={badge.url}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:underline"
        >
          {badge.url}
        </Link>
      </td>
      <td className="px-4 py-2">{isoDatePrefix(badge.createdAt)}</td>
      <td className="px-4 py-2">
        {/* The actions menu is a shadcn dropdown like the units
        table, so it opens only after hydration. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            aria-label="Actions"
            className="cursor-pointer rounded px-2 py-1 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            ⋯
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link to="/badges/$badgeId/edit" params={{ badgeId: badge.id }}>
                Edit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link to="/badges/$badgeId" params={{ badgeId: badge.id }}>
                View
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={openConfirm}
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              Delete badge
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete badge?</AlertDialogTitle>
              <AlertDialogDescription>
                Delete “{badge.title}”? This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} disabled={deleting}>
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </td>
    </tr>
  )
}

function Badges() {
  const pageData = Route.useLoaderData()
  const badges = pageData.data?.badges ?? []
  const initialSetting =
    pageData.setting.status === 'ok' ? pageData.setting.badgeSetting : null

  return (
    <div className="p-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">Badges</h1>
        <Link
          to="/badges/new"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          Add badge
        </Link>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">URL</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {badges.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={4}>
                No badges yet.{' '}
                <Link to="/badges/new" className="underline">
                  Add badge
                </Link>
              </td>
            </tr>
          ) : (
            badges.map((badge) => <BadgeRow key={badge.id} badge={badge} />)
          )}
        </tbody>
      </table>
      <BadgeSettingSection badges={badges} initialSetting={initialSetting} />
    </div>
  )
}
