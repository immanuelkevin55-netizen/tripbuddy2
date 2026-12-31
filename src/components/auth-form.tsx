'use client'

import { useState } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { Field, Notice } from '@/components/ui'
import { Submit } from '@/components/client'
import { passwordAuthAction } from '@/app/actions'
import { cn } from '@/lib/cn'

export type AuthMode = 'signin' | 'signup' | 'reset'

export function AuthForm({
  next,
  initialMode = 'signin',
  error,
  message,
}: {
  next: string
  initialMode?: AuthMode
  error?: string
  message?: string
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [showPassword, setShowPassword] = useState(false)

  const switchMode = (m: AuthMode) => {
    setMode(m)
    setShowPassword(false)
  }

  return (
    <div className="mt-8">
      <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 rounded-full border border-line bg-wash p-1">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          onClick={() => switchMode('signin')}
          className={cn(
            'rounded-full px-4 py-2 text-sm font-medium transition-all duration-300',
            mode === 'signin' ? 'bg-raised text-ink shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          onClick={() => switchMode('signup')}
          className={cn(
            'rounded-full px-4 py-2 text-sm font-medium transition-all duration-300',
            mode === 'signup' ? 'bg-raised text-ink shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          Create account
        </button>
      </div>

      {error && <Notice tone="bad" className="mt-5">{error}</Notice>}
      {message && <Notice tone="good" className="mt-5">{message}</Notice>}

      <form action={passwordAuthAction} className="mt-6 flex flex-col gap-5">
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="mode" value={mode} />

        {mode === 'signup' && (
          <Field label="Your name">
            <input className="input" name="name" required minLength={2} autoComplete="name" placeholder="Arun Kumar" />
          </Field>
        )}

        <Field label="Email">
          <input className="input" type="email" name="email" required autoComplete="email" placeholder="you@example.com" />
        </Field>

        {mode !== 'reset' && (
          <Field
            label="Password"
            hint={mode === 'signup' ? 'Use at least 8 characters' : undefined}
          >
            <div className="relative">
              <input
                className="input pr-12"
                type={showPassword ? 'text' : 'password'}
                name="password"
                required
                minLength={mode === 'signup' ? 8 : 1}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder={mode === 'signup' ? 'Create a strong password' : 'Enter your password'}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-muted transition-colors hover:bg-wash hover:text-ink"
              >
                {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </div>
          </Field>
        )}

        {mode === 'signin' && (
          <div className="-mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => switchMode('reset')}
              className="text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
            >
              Forgot password?
            </button>
          </div>
        )}

        <Submit size="lg" className="mt-1 w-full">
          {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          <ArrowRight className="arrow h-4 w-4" aria-hidden />
        </Submit>

        {mode === 'reset' && (
          <button
            type="button"
            onClick={() => switchMode('signin')}
            className="text-center text-sm text-muted hover:text-ink"
          >
            Back to sign in
          </button>
        )}
      </form>
    </div>
  )
}
