'use client'

import { RotateCcw } from 'lucide-react'
import { Button, LinkButton } from '@/components/ui'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-5 py-16 sm:px-8">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="mt-4 text-[40px] leading-[1.02] sm:text-[52px]">We hit an unexpected <em>bump</em></h1>
      <p className="mt-4 text-[17px] leading-relaxed text-muted">
        Please try again. If the problem keeps happening, return home and reopen the page.
      </p>
      {error.digest && <p className="mt-3 text-xs text-muted">Reference: {error.digest}</p>}
      <div className="mt-8 flex flex-wrap gap-3">
        <Button type="button" size="lg" onClick={() => reset()}>
          <RotateCcw className="h-4 w-4" aria-hidden />
          Try again
        </Button>
        <LinkButton href="/" size="lg" variant="outline">Home</LinkButton>
      </div>
    </main>
  )
}
