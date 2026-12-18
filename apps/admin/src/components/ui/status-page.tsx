import type * as React from 'react'
import { cn } from '@/lib/utils'

type StatusPageProps = {
  title: string
  description: string
  status: 'not-found' | 'error'
  children?: React.ReactNode
}

// The full-page state for a missing resource or a load error.
function StatusPage({ title, description, status, children }: StatusPageProps) {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">{title}</h1>
      <p
        className={cn(
          'mt-2 text-sm',
          status === 'error' ? 'text-destructive' : 'text-neutral-500',
        )}
      >
        {description}
      </p>
      {children}
    </div>
  )
}

export { StatusPage }
