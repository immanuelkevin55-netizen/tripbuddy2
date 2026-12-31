'use client'

import { RotateCcw } from 'lucide-react'
import { Button, Card, LinkButton } from '@/components/ui'

export default function TripError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <Card className="mx-auto my-8 max-w-xl p-8">
      <p className="eyebrow">Trip section error</p>
      <h2 className="mt-3 font-display text-3xl leading-tight">Could not load this <em>section</em></h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        Something went wrong while loading this trip view. You can try again or head back to your trips.
      </p>
      {error.digest && <p className="mt-3 text-xs text-muted">Reference: {error.digest}</p>}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button type="button" onClick={() => reset()}>
          <RotateCcw className="h-4 w-4" aria-hidden />
          Try again
        </Button>
        <LinkButton href="/trips" variant="outline">Back to my trips</LinkButton>
      </div>
    </Card>
  )
}
