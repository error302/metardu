'use client';

import { useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { getProviders, signIn } from 'next-auth/react'
import { Eye, EyeOff, ArrowLeft, AlertTriangle } from 'lucide-react'
import MetarduLogo from '@/components/MetarduLogo'
import Image from 'next/image'
import { logger } from '@/lib/logger'
import { safeRedirectPath } from '@/lib/auth/safeRedirect'
import { authFetch, signInErrorMessage } from '@/lib/auth/client'
import { Capacitor } from '@capacitor/core'
import { tr } from '@/lib/i18n/runtime'

type View = 'login' | 'forgot' | 'sent'

/* ── OAuth provider SVG icons (inline for zero-dependency rendering) ── */

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  )
}

function MicrosoftIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="10" height="10" fill="#F25022" />
      <rect x="13" y="1" width="10" height="10" fill="#7FBA00" />
      <rect x="1" y="13" width="10" height="10" fill="#00A4EF" />
      <rect x="13" y="13" width="10" height="10" fill="#FFB900" />
    </svg>
  )
}

function LoginForm() {
  const searchParams = useSearchParams()

  const [view, setView] = useState<View>(() => searchParams.get('recovery') === '1' ? 'forgot' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [loading, setLoading] = useState(false)
  const [oauthLoading, setOauthLoading] = useState<string | null>(null)
  const [availableOAuthProviders, setAvailableOAuthProviders] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [emailError, setEmailError] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [emailTouched, setEmailTouched] = useState(false)
  const [passwordTouched, setPasswordTouched] = useState(false)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [isNativeApp, setIsNativeApp] = useState(false)

  useEffect(() => {
    try { setIsNativeApp(Capacitor.isNativePlatform()) } catch { /* plain web runtime */ }
  }, [])

  useEffect(() => { document.title = 'Login — METARDU' }, [])

  const authFailure = searchParams.get('error')
  useEffect(() => {
    if (!authFailure) return
    setError(authFailure === 'AccessDenied' || authFailure === 'OAuthAccountNotLinked'
      ? 'This sign-in could not be completed. Use your existing sign-in method, or contact support for help accessing your account.'
      : 'Unable to complete sign-in. Please try again or use another sign-in method.')
  }, [authFailure])

  useEffect(() => {
    let active = true
    void getProviders()
      .then((providers) => {
        if (!active) return
        setAvailableOAuthProviders({
          google: Boolean(providers?.google),
          'azure-ad': Boolean(providers?.['azure-ad']),
        })
      })
      .catch(() => {
        if (active) setAvailableOAuthProviders({})
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    try {
      if (localStorage.getItem('metardu_remember') === 'true') setRememberMe(true)
    } catch { /* Browser storage is optional for signing in. */ }
  }, [])

  const getRedirectTo = () => {
    const param = searchParams.get('next') || searchParams.get('redirectTo') || searchParams.get('callbackUrl')
    if (param) return safeRedirectPath(param)
    if (typeof window !== 'undefined') {
      try { return safeRedirectPath(localStorage.getItem('auth:redirect')) } catch { return '/dashboard' }
    }
    return '/dashboard'
  }

  const validateEmail = (value: string) => {
    value = value.trim()
    if (!value) return 'Please enter your email address'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Please enter a valid email address'
    return ''
  }

  const validatePassword = (value: string) => {
    if (!value) return 'Please enter your password'
    return ''
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setEmailTouched(true)
    setPasswordTouched(true)

    const emailErr = validateEmail(email)
    const passErr = validatePassword(password)
    setEmailError(emailErr)
    setPasswordError(passErr)
    if (emailErr || passErr) {
      return
    }

    setError('')
    setLoading(true)

    try {
      const result = await signIn('credentials', {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      })

      setLoading(false)

      if (!result?.ok || result.error) {
        if (result?.error === 'AUTH_SERVICE_UNAVAILABLE' || result?.error === 'ACCOUNT_TEMPORARILY_LOCKED') {
          setError(signInErrorMessage(result.error))
          return
        }
        // Check if the database is available — if not, show a service-unavailable message
        try {
          const healthRes = await authFetch('/api/public/health', {})
          const healthData = await healthRes.json() as { checks?: { database?: string } }
          if (healthData.checks?.database === 'error') {
            setError('Service temporarily unavailable. The database is not reachable. Please try again later.')
            return
          }
        } catch {
          // Health check itself failed — likely a network issue
        }
        setError(result ? signInErrorMessage(result.error ?? undefined) : 'Sign-in could not be completed. Please try again.')
        return
      }
      const destination = getRedirectTo()
      try {
        if (rememberMe) localStorage.setItem('metardu_remember', 'true')
        else localStorage.removeItem('metardu_remember')
        localStorage.removeItem('auth:redirect')
      } catch { /* Storage restrictions must not prevent a valid sign-in. */ }
      window.location.href = destination
    } catch (err) {
      logger.error('Login error:', { error: err })
      setLoading(false)
      setError('An error occurred. Please try again.')
    }
  }

  const handleOAuthSignIn = async (provider: 'google' | 'azure-ad') => {
    setError('')
    setOauthLoading(provider)
    try {
      await signIn(provider, {
        callbackUrl: getRedirectTo(),
      })
    } catch (err) {
      logger.error('OAuth sign-in error:', { error: err })
      setOauthLoading(null)
      setError('Unable to sign in with this provider. Please try again.')
    }
  }

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setEmailTouched(true)

    const emailErr = validateEmail(email)
    setEmailError(emailErr)
    if (emailErr) return

    setLoading(true)
    try {
      const res = await authFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), next: getRedirectTo() }),
      })
      if (res.ok) {
        setView('sent')
      } else {
        const data = await res.json().catch(() => ({})) as { error?: string }
        setError(data.error || 'Unable to send reset link. Please try again.')
      }
    } catch {
      setError('A network error occurred. Please check your connection and try again.')
    }
    setLoading(false)
  }

  return (
    <div className="relative isolate min-h-screen min-h-[100svh] w-full overflow-hidden auth-page metardu-login">
      {/* A page-wide charcoal veil keeps the contour map quiet behind the form. */}
      <div className="absolute inset-0 -z-10 bg-[var(--bg-primary)]" aria-hidden="true">
        {/* Pre-loaded topographic PNG — optimized with next/image */}
        <Image
          src="/images/signin-topo.webp"
          alt=""
          onLoad={() => setImageLoaded(true)}
          fill
          priority
          sizes="100vw"
          className={[
            'object-cover transition-opacity duration-700',
            imageLoaded ? 'opacity-100' : 'opacity-0',
          ].join(' ')}
        />
        <div className="absolute inset-0 metardu-login-veil" />
      </div>

      {/* Top brand bar */}
      <header className="relative z-10 flex items-center justify-between px-4 min-[480px]:px-5 sm:px-8 lg:px-12 py-4 sm:py-5">
        <a
          href="/"
          className="group inline-flex items-center gap-3 drop-shadow-lg"
        >
          <MetarduLogo size={36} showWordmark={true} color="#FFFFFF" />
        </a>
      </header>

      {/* Main content */}
      <main className="relative z-10 flex min-h-[calc(100svh-68px)] items-center justify-center px-4 py-5 min-[480px]:px-6 sm:py-10 sm:pb-16 lg:py-14 [@media(max-height:720px)]:py-3">
        <div className="w-full max-w-[21rem] min-[480px]:max-w-sm md:max-w-md lg:max-w-[26rem]">
              {view === 'login' && (
                <>
                  <div className="mb-5 sm:mb-8 [@media(max-height:720px)]:mb-4">
                    <h1 className="text-[clamp(1.7rem,7vw,2.5rem)] leading-tight font-semibold tracking-tight text-white">
{tr('ui.welcomeBack')}
                    </h1>
                    <p className="text-sm sm:text-base text-white/75 mt-2 sm:mt-3">
                      {tr('ui.loginSubtitle')}
                    </p>
                  </div>

                  {searchParams.get('reset') === 'success' && <p role="status" className="mb-5 text-sm text-emerald-200">Your password has been updated. Sign in with your new password.</p>}
                  {/* ── OAuth Buttons (shown first for prominence) ── */}
                  {(availableOAuthProviders.google || availableOAuthProviders['azure-ad']) && (
                    <div className="space-y-3">
                      {availableOAuthProviders.google && (
                        <button
                          type="button"
                          onClick={() => handleOAuthSignIn('google')}
                          disabled={oauthLoading !== null}
                          className="w-full py-3 px-4 bg-white/[0.07] border border-white/15 hover:bg-white/[0.12] hover:border-white/25 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                        >
                          {oauthLoading === 'google' ? (
                            <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          ) : (
                            <GoogleIcon className="w-5 h-5 shrink-0" />
                          )}
                          {oauthLoading === 'google' ? 'Connecting...' : tr('ui.continueWithGoogle')}
                        </button>
                      )}

                      {availableOAuthProviders['azure-ad'] && (
                        <button
                          type="button"
                          onClick={() => handleOAuthSignIn('azure-ad')}
                          disabled={oauthLoading !== null}
                          className="w-full py-3 px-4 bg-white/[0.07] border border-white/15 hover:bg-white/[0.12] hover:border-white/25 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                        >
                          {oauthLoading === 'azure-ad' ? (
                            <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          ) : (
                            <MicrosoftIcon className="w-5 h-5 shrink-0" />
                          )}
                          {oauthLoading === 'azure-ad' ? 'Connecting...' : 'Continue with Microsoft'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* ── Divider ── */}
                  {Object.values(availableOAuthProviders).some(Boolean) && (
                    <div className="my-6">
                      <div className="flex justify-center text-xs">
                        <span className="px-3 bg-transparent text-white/65 uppercase tracking-wider">
                          {tr('ui.orSignInWithEmail')}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* ── Credentials Form ── */}
                  <form onSubmit={handleLogin} className="space-y-4 sm:space-y-5">
                    {error && (
                      <div role="alert" className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-300 text-sm flex items-start gap-2">
                        <span className="mt-0.5"><AlertTriangle className="w-3.5 h-3.5 inline shrink-0" /></span>
                        <span>{error}</span>
                      </div>
                    )}

                    <div>
                      <label htmlFor="login-email" className="block text-xs font-medium uppercase tracking-wider text-white/80 mb-2">
                        Email
                      </label>
                      <input
                        id="login-email"
                        type="email"
                        aria-invalid={emailTouched && Boolean(emailError)}
                        aria-describedby={emailTouched && emailError ? 'login-email-error' : undefined}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={() => {
                          setEmailTouched(true)
                          setEmailError(validateEmail(email))
                        }}
                        className="metardu-login-field w-full px-4 py-3 text-base"
                        autoComplete="email"
                        placeholder="you@example.com"
                      />
                      {emailTouched && emailError && (
                        <p id="login-email-error" className="text-red-300 text-xs mt-1.5">{emailError}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="login-password" className="block text-xs font-medium uppercase tracking-wider text-white/80 mb-2">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="login-password"
                          aria-invalid={passwordTouched && Boolean(passwordError)}
                          aria-describedby={passwordTouched && passwordError ? 'login-password-error' : undefined}
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          onBlur={() => {
                            setPasswordTouched(true)
                            setPasswordError(validatePassword(password))
                          }}
                          className="metardu-login-field w-full px-4 py-3 pr-14 text-base"
                          autoComplete="current-password"
                          placeholder="••••••••"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-1 top-1/2 -translate-y-1/2 grid min-h-11 min-w-11 place-items-center rounded-lg text-white/70 hover:text-white transition-colors"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {passwordTouched && passwordError && (
                        <p id="login-password-error" className="text-red-300 text-xs mt-1.5">{passwordError}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="flex min-h-11 items-center gap-2 cursor-pointer group">
                        <input aria-label={tr('ui.rememberMe')}
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-4 h-4 rounded border-white/20 bg-[var(--auth-field)] text-[var(--accent)] focus:ring-[color-mix(in_srgb,var(--accent)_50%,transparent)]"
                        />
                        <span className="text-sm text-white/70 group-hover:text-white/90 transition-colors">
                          {tr('ui.rememberMe')}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setView('forgot')
                          setError('')
                        }}
                        className="min-h-11 text-sm text-[#E7A77D] hover:text-[#F3C6A8] hover:underline transition-colors"
                      >
                        {tr('ui.forgotPassword')}
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="metardu-login-submit w-full min-h-12 py-3.5 font-semibold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {loading && (
                        <span className="w-4 h-4 border-2 border-black/40 border-t-black rounded-full animate-spin" />
                      )}
                      {loading ? 'Signing in...' : tr('nav.login')}
                    </button>
                  </form>

                  {availableOAuthProviders.google && (
                    <p className="mt-5 text-center text-xs leading-relaxed text-white/60">
                      Created your account with Google? It has no password yet — continue with Google above, or use Forgot password to set an email password you can also use inside the app.
                    </p>
                  )}
                  {isNativeApp && (
                    <p role="note" className="mt-2 text-center text-xs leading-relaxed text-white/60">
                      Google sign-in cannot finish inside the app, so email and password is the sign-in method here.
                    </p>
                  )}

                  <p className="text-center mt-6 text-white/60 text-sm">
                    Don&apos;t have an account?{' '}
                    <a
                      href={`/register?next=${encodeURIComponent(getRedirectTo())}`}
                      className="text-[#E7A77D] hover:text-[#F3C6A8] hover:underline font-medium transition-colors"
                    >
                      Create one
                    </a>
                  </p>
                </>
              )}

              {view === 'forgot' && (
                <>
                  <div className="mb-8">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                      Reset your password
                    </h1>
                    <p className="text-sm text-white/60 mt-1.5">
                      Enter your email and we&apos;ll send you a reset link.
                    </p>
                  </div>

                  <form onSubmit={handleForgotPassword} className="space-y-5">
                    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                    <div>
                      <label htmlFor="forgot-email" className="block text-xs font-medium uppercase tracking-wider text-white/80 mb-2">
                        Email
                      </label>
                      <input
                        id="forgot-email"
                        type="email"
                        aria-invalid={emailTouched && Boolean(emailError)}
                        aria-describedby={emailTouched && emailError ? 'forgot-email-error' : undefined}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={() => {
                          setEmailTouched(true)
                          setEmailError(validateEmail(email))
                        }}
                        className="metardu-login-field w-full px-4 py-3 text-base"
                        autoComplete="email"
                        placeholder="you@example.com"
                      />
                      {emailTouched && emailError && (
                        <p id="forgot-email-error" className="text-red-300 text-xs mt-1.5">{emailError}</p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="metardu-login-submit w-full min-h-12 py-3.5 font-semibold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {loading && (
                        <span className="w-4 h-4 border-2 border-black/40 border-t-black rounded-full animate-spin" />
                      )}
                      {loading ? 'Sending...' : 'Send Reset Link'}
                    </button>
                  </form>

                  <button
                    onClick={() => {
                      setView('login')
                      setError('')
                      setEmailTouched(false)
                      setPasswordTouched(false)
                    }}
                    className="flex items-center gap-2 text-sm text-[#E7A77D] hover:text-[#F3C6A8] hover:underline mt-6 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to sign in
                  </button>
                </>
              )}

              {view === 'sent' && (
                <div className="text-center py-2">
                  <div className="grid place-items-center w-16 h-16 rounded-full bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--accent)_30%,transparent)] mx-auto mb-5">
                    <svg className="w-8 h-8 text-[var(--accent)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <h1 className="text-3xl font-semibold tracking-tight text-white mb-2">Check your email</h1>
                  <p className="text-white/60 mb-1">If an account matches this address, you will receive a reset link. Check your inbox and spam folder:</p>
                  <p className="text-white font-medium mb-6">{email}</p>

                  <button
                    onClick={() => {
                      setView('login')
                      setError('')
                      setEmailTouched(false)
                      setPasswordTouched(false)
                    }}
                    className="flex items-center gap-2 text-sm text-[#E7A77D] hover:text-[#F3C6A8] hover:underline mx-auto transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to sign in
                  </button>
                </div>
              )}
        </div>
      </main>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-primary)] flex items-center justify-center auth-page">
          <MetarduLogo size={56} showWordmark={false} />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  )
}
