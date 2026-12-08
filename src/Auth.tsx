import { useState, type FormEvent } from 'react'
import { supabase } from './lib/supabase'
import './Auth.css'

type Props = {
  onComplete: () => void
}

type Mode = 'login' | 'register'

export default function Auth({ onComplete }: Props) {
  const [mode, setMode] = useState<Mode>('register')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setError('')
    setInfo('')

    const cleanEmail = email.trim().toLowerCase()
    const cleanUsername = username.trim().replace(/^@/, '').toLowerCase()

    if (!cleanEmail) {
      setError('Введи Email.')
      return
    }

    if (password.length < 8) {
      setError('Пароль должен содержать минимум 8 символов.')
      return
    }

    if (mode === 'register' && !/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
      setError('Username: 3–20 символов, только a-z, 0-9 и _.')
      return
    }

    setBusy(true)

    try {
      if (mode === 'register') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              username: cleanUsername,
            },
          },
        })

        if (signUpError) {
          const message = signUpError.message.toLowerCase()

          if (message.includes('already registered') || message.includes('already been registered')) {
            throw new Error('Этот Email уже зарегистрирован. Переключись на вход.')
          }

          if (message.includes('duplicate key') || message.includes('unique constraint')) {
            throw new Error('Этот Username уже занят. Придумай другой.')
          }

          throw signUpError
        }

        if (data.session) {
          onComplete()
        } else {
          setInfo('Аккаунт создан. Теперь войди, используя Email и пароль.')
          setMode('login')
          setPassword('')
        }
      } else {
        const { data, error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        })

        if (signInError) {
          const message = signInError.message.toLowerCase()

          if (message.includes('invalid login credentials')) {
            throw new Error('Неверный Email или пароль.')
          }

          if (message.includes('email not confirmed')) {
            throw new Error('Email не подтверждён. Проверь настройки Supabase.')
          }

          throw signInError
        }

        if (data.session) {
          onComplete()
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Произошла ошибка. Попробуй ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  function switchMode(nextMode: Mode) {
    setMode(nextMode)
    setPassword('')
    setError('')
    setInfo('')
  }

  return (
    <main className="auth-screen">
      <div className="auth-glow auth-glow-one" />
      <div className="auth-glow auth-glow-two" />

      <section className="auth-card">
        <div className="auth-brand">
          <div className="auth-logo">V</div>
          <h1>VOID</h1>
          <span>YOUR PRIVATE SPACE</span>
        </div>

        <div className="auth-heading">
          <h2>
            {mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}
          </h2>
          <p>
            {mode === 'login'
              ? 'Войди в своё пространство'
              : 'Твоя история в VOID начинается здесь'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>Email</label>
          <input
            type="email"
            placeholder="name@example.com"
            value={email}
            onChange={event => setEmail(event.target.value)}
            autoComplete="email"
            required
          />

          {mode === 'register' && (
            <>
              <label>Username</label>
              <input
                type="text"
                placeholder="@username"
                value={username}
                onChange={event => setUsername(event.target.value.replace(/^@/, ''))}
                autoComplete="username"
                maxLength={20}
                required
              />
            </>
          )}

          <label>Пароль</label>
          <input
            type="password"
            placeholder="Минимум 8 символов"
            value={password}
            onChange={event => setPassword(event.target.value)}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            minLength={8}
            required
          />

          {error && <div className="auth-error">{error}</div>}
          {info && <div className="auth-hint">{info}</div>}

          <button className="auth-primary" type="submit" disabled={busy}>
            {busy
              ? 'Подождите...'
              : mode === 'login'
                ? 'Войти в VOID'
                : 'Создать аккаунт'}
          </button>
        </form>

        <div className="auth-switch">
          {mode === 'login' ? 'Нет аккаунта?' : 'Уже есть аккаунт?'}
          <button
            type="button"
            onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            disabled={busy}
          >
            {mode === 'login' ? 'Создать' : 'Войти'}
          </button>
        </div>

        <div className="auth-footer">
          VOID · PRIVATE COMMUNICATION
        </div>
      </section>
    </main>
  )
}
