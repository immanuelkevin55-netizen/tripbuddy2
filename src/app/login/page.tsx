import { redirect } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { currentUserId, demoPersonas } from '@/lib/auth'
import { isDemoMode } from '@/lib/db'
import { SplitShell } from '@/components/split-shell'
import { AuthForm, type AuthMode } from '@/components/auth-form'
import { Avatar, Field, Notice } from '@/components/ui'
import { Submit } from '@/components/client'
import { safeNextPath } from '@/lib/safe-next'
import { demoCreateAction, demoSignInAction } from '../actions'

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string; error?: string; message?: string }> }) {
  const { next = '', mode, error, message } = await searchParams
  const safeNext = next ? safeNextPath(next, '') : ''
  const initialMode: AuthMode = mode === 'signup' || mode === 'reset' ? mode : 'signin'

  if (!isDemoMode()) {
    if (await currentUserId()) redirect(safeNext || '/trips')
    return (
      <SplitShell quote={<>Every great trip starts with <em>one</em> yes.</>} caption="Sign in to pick up where your group left off.">
        <p className="eyebrow">Welcome back</p>
        <h1 className="mt-4 text-[44px] leading-[1] sm:text-[60px]">
          {initialMode === 'signup' ? <>Create <em>account</em></> : initialMode === 'reset' ? <>Reset <em>password</em></> : <>Sign <em>in</em></>}
        </h1>
        <p className="mt-4 text-[17px] leading-relaxed text-muted">
          Use your email and password to manage your trips, or create a free account in seconds.
        </p>
        <AuthForm next={safeNext} initialMode={initialMode} error={error} message={message} />
      </SplitShell>
    )
  }

  const people = await demoPersonas()
  return (
    <SplitShell quote={<>Fifteen friends. One plan. <em>Zero</em> chaos.</>} caption="Yercaud, February 2027 — a fictional sample trip.">
      <p className="eyebrow">Demo access</p>
      <h1 className="mt-4 text-[44px] leading-[1] sm:text-[60px]">Who are you <em>today?</em></h1>
      <p className="mt-4 text-[17px] leading-relaxed text-muted">Step into anyone&apos;s shoes to see the trip through their eyes. Switch any time from the account menu.</p>

      {safeNext.startsWith('/join/') && <Notice tone="info" className="mt-6">You are opening an invitation. Pick someone who is not on that trip yet, or add yourself below.</Notice>}

      <ul className="stagger mt-10 flex flex-col border-t border-line">
        {people.map((p) => {
          const role = p.role?.includes('organiser') ? 'Organiser' : p.role ? 'Member' : 'New'
          return (
            <li key={p.id} className="border-b border-line">
              <form action={demoSignInAction}>
                <input type="hidden" name="userId" value={p.id} />
                <input type="hidden" name="next" value={safeNext} />
                <button className="group flex w-full items-center gap-4 py-4 text-left transition-[padding] duration-500 ease-[var(--ease-out)] hover:pl-3 focus-visible:pl-3 focus-visible:outline-none">
                  <span className="transition-transform duration-500 ease-[var(--ease-spring)] group-hover:scale-110"><Avatar name={p.full_name} color={p.avatar_color} size={44} /></span>
                  <span className="flex-1">
                    <span className="block font-display text-[22px] leading-tight tracking-[-0.01em]">{p.full_name}</span>
                    <span className={`eyebrow mt-1 block ${role === 'Organiser' ? 'text-accent-deep' : ''}`}>{role}</span>
                  </span>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line transition-all duration-500 ease-[var(--ease-spring)] group-hover:border-ink group-hover:bg-ink group-hover:text-paper">
                    <ArrowRight className="h-4 w-4 transition-transform duration-500 group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </button>
              </form>
            </li>
          )
        })}
      </ul>

      <div className="mt-10 rounded-[28px] bg-wash p-6 sm:p-7">
        <h2 className="font-display text-[24px] leading-tight">Or join as <em>yourself</em></h2>
        <p className="mt-1 text-sm text-muted">Create a new fictional demo person.</p>
        <form action={demoCreateAction} className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end">
          <input type="hidden" name="next" value={safeNext} />
          <Field label="Name" className="flex-1"><input className="input" name="name" required minLength={2} placeholder="Your name" /></Field>
          <Field label="Email (optional)" className="flex-1"><input className="input" type="email" name="email" placeholder="you@example.com" /></Field>
          <Submit>Continue<ArrowRight className="arrow h-4 w-4" aria-hidden /></Submit>
        </form>
      </div>

      <p className="mt-6 text-xs leading-relaxed text-muted">Demo sign-in: no passwords, local data only. These people are fictional sample members. Configure Supabase to use real accounts.</p>
    </SplitShell>
  )
}
