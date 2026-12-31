export default function Loading() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1240px] flex-col gap-8 px-5 py-10 sm:px-8" aria-busy="true" aria-label="Loading page">
      <div className="flex items-center justify-between">
        <div className="h-9 w-36 animate-pulse rounded-full bg-ink/[0.06]" />
        <div className="h-9 w-24 animate-pulse rounded-full bg-ink/[0.06]" />
      </div>
      <div className="h-44 animate-pulse rounded-[32px] bg-ink/[0.05]" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-36 animate-pulse rounded-[24px] bg-ink/[0.05]" />
        <div className="h-36 animate-pulse rounded-[24px] bg-ink/[0.05]" />
        <div className="h-36 animate-pulse rounded-[24px] bg-ink/[0.05]" />
      </div>
    </div>
  )
}
