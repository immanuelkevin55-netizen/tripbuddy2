export default function TripLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading trip section">
      <div className="space-y-3">
        <div className="h-3 w-24 animate-pulse rounded-full bg-ink/[0.08]" />
        <div className="h-10 w-64 max-w-full animate-pulse rounded-2xl bg-ink/[0.06]" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded-full bg-ink/[0.05]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="h-28 animate-pulse rounded-[24px] bg-ink/[0.05]" />
        <div className="h-28 animate-pulse rounded-[24px] bg-ink/[0.05]" />
        <div className="h-28 animate-pulse rounded-[24px] bg-ink/[0.05]" />
        <div className="h-28 animate-pulse rounded-[24px] bg-ink/[0.05]" />
      </div>
      <div className="h-64 animate-pulse rounded-[28px] bg-ink/[0.05]" />
    </div>
  )
}
