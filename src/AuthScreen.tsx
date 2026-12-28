import { useEffect, useState, type FormEvent } from 'react'
import { Sparkles } from 'lucide-react'
import { supabase } from './services/supabase'
import './auth.css'

type AuthMode = 'sign-in' | 'sign-up'

type AuthScreenProps = {
  configured: boolean
  notice: string
}

function AuthScreen({ configured, notice }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState(notice)
  const [errorMessage, setErrorMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setMessage(notice)
  }, [notice])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage('')
    setMessage('')

    const client = supabase
    if (!client) {
      setErrorMessage('Authentication is not configured. Add the Supabase URL and publishable key, then reload.')
      return
    }

    setSubmitting(true)
    try {
      if (mode === 'sign-up') {
        const { data, error } = await client.auth.signUp({ email: email.trim(), password })
        if (error) {
          setErrorMessage(error.message)
          return
        }
        if (data.session) {
          setMessage('Your account is ready.')
        } else {
          setMode('sign-in')
          setMessage('Check your email for a confirmation link. Confirm your address before signing in.')
        }
        return
      }

      const { error } = await client.auth.signInWithPassword({ email: email.trim(), password })
      if (error) {
        setErrorMessage(
          error.message.toLowerCase().includes('email not confirmed')
            ? 'Please confirm your email address using the link we sent before signing in.'
            : error.message,
        )
        return
      }
      setMessage('Signed in successfully.')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Authentication could not be completed.')
    } finally {
      setSubmitting(false)
    }
  }

  const switchMode = () => {
    setMode(current => current === 'sign-in' ? 'sign-up' : 'sign-in')
    setErrorMessage('')
    setMessage('')
  }

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand"><span><Sparkles size={18} /></span> DAYFOLIO</div>
        <p className="auth-eyebrow">A GENTLER WAY TO GROW</p>
        <h1 id="auth-title">{mode === 'sign-in' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="auth-description">
          {mode === 'sign-in'
            ? 'Sign in to continue to your personal Dayfolio.'
            : 'Create an account to begin your personal Dayfolio.'}
        </p>

        {!configured && (
          <p className="auth-message auth-error" role="alert">
            Authentication is unavailable. Configure the Supabase URL and publishable key, then reload.
          </p>
        )}
        {message && <p className="auth-message" role="status">{message}</p>}
        {errorMessage && <p className="auth-message auth-error" role="alert">{errorMessage}</p>}

        <form className="auth-form" onSubmit={submit}>
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={event => setEmail(event.target.value)}
              required
              disabled={!configured || submitting}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
              value={password}
              onChange={event => setPassword(event.target.value)}
              required
              disabled={!configured || submitting}
            />
          </label>
          <button className="primary-button auth-submit" type="submit" disabled={!configured || submitting}>
            {submitting ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Sign up'}
          </button>
        </form>

        <p className="auth-switch">
          {mode === 'sign-in' ? 'New to Dayfolio?' : 'Already have an account?'}
          {' '}
          <button type="button" onClick={switchMode} disabled={submitting}>
            {mode === 'sign-in' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </section>
    </main>
  )
}

export default AuthScreen
