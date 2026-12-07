import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from './lib/supabase'
import './Auth.css'

type Props = {
  onComplete: () => void
}

type Mode = 'login' | 'register'
type Step = 'email' | 'code'

export default function Auth({ onComplete }: Props) {
  const [mode, setMode] = useState<Mode>('register')
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session) onComplete()
      }
    )

    return () => subscription.unsubscribe()
  }, [onComplete])

  async function sendCode(event?: FormEvent<HTMLFormElement>, requestedMode?: Mode) {
    event?.preventDefault()

    const currentMode = requestedMode ?? mode
    const cleanEmail = email.trim().toLowerCase()
    const cleanUsername = username.trim().replace(/^@/, '').toLowerCase()

    setError('')
    setInfo('')

    if (!cleanEmail) {
      setError('Введи Email.')
      return
    }

    if (currentMode === 'register') {
      if (!/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
        setError('Username: 3–20 символов, только a-z, 0-9 и _.')
        return
      }
    }

    setBusy(true)

    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: currentMode === 'register',
          data: currentMode === 'register'
            ? { username: cleanUsername }
            : undefined,
        },
      })

      if (otpError) {
        const message = otpError.message.toLowerCase()

        if (message.includes('rate limit')) {
          throw new Error('Слишком много запросов. Подожди немного и попробуй снова.')
        }

        if (message.includes('already registered')) {
          throw new Error('Этот Email уже зарегистрирован. Переключись на вход.')
        }

        throw otpError
      }

      setMode(currentMode)
      setStep('code')
      setCode('')
      setInfo('Код отправлен на ' + cleanEmail + '. Проверь входящие и папку «Спам».')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить код.')
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setInfo('')

    const cleanEmail = email.trim().toLowerCase()
    const cleanCode = code.trim()

    if (!/^\d{8}$/.test(cleanCode)) {
      setError('Введи восьмизначный код из письма.')
      return
    }

    setBusy(true)

    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type: 'email',
      })

      if (verifyError) {
        const message = verifyError.message.toLowerCase()

        if (message.includes('expired') || message.includes('invalid')) {
          throw new Error('Код неверный или устарел. Запроси новый.')
        }

        throw verifyError
      }

      onComplete()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось подтвердить код.')
    } finally {
      setBusy(false)
    }
  }

  function switchMode(nextMode: Mode) {
    setMode(nextMode)
    setStep('email')
    setCode('')
    setError('')
    setInfo('')
  }

  function changeEmail() {
    setStep('email')
    setCode('')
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
            {step === 'code'
              ? 'Проверь почту'
              : mode === 'login'
                ? 'С возвращением'
                : 'Создать аккаунт'}
          </h2>
          <p>
            {step === 'code'
              ? 'Введи одноразовый код из письма'
              : mode === 'login'
                ? 'Войди в своё пространство без пароля'
                : 'Твоя история в VOID начинается здесь'}
          </p>
        </div>

        {step === 'email' ? (
          <form onSubmit={event => sendCode(event)} className="auth-form">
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

            {error && <div className="auth-error">{error}</div>}
            {info && <div className="auth-hint">{info}</div>}

            <button className="auth-primary" type="submit" disabled={busy}>
              {busy ? 'Отправляем...' : 'Получить код на почту'}
            </button>

            {mode === 'login' && (
              <button
                className="auth-forgot"
                type="button"
                onClick={() => sendCode(undefined, 'login')}
                disabled={busy}
              >
                Забыл пароль? Получить новый код
              </button>
            )}
          </form>
        ) : (
          <form onSubmit={verifyCode} className="auth-form">
            <label>Код подтверждения</label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={code}
              onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
              maxLength={8}
              required
            />

            <div className="auth-hint">
              Письмо отправлено на {email.trim().toLowerCase()}.
            </div>

            {error && <div className="auth-error">{error}</div>}
            {info && <div className="auth-hint">{info}</div>}

            <button className="auth-primary" type="submit" disabled={busy}>
              {busy ? 'Проверяем...' : 'Подтвердить и войти'}
            </button>

            <button
              className="auth-forgot"
              type="button"
              onClick={() => sendCode()}
              disabled={busy}
            >
              Отправить код повторно
            </button>

            <button
              className="auth-forgot"
              type="button"
              onClick={changeEmail}
              disabled={busy}
            >
              Изменить Email
            </button>
          </form>
        )}

        {step === 'email' && (
          <div className="auth-switch">
            {mode === 'login' ? 'Нет аккаунта?' : 'Уже есть аккаунт?'}
            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login' ? 'Создать' : 'Войти'}
            </button>
          </div>
        )}

        <div className="auth-footer">
          VOID · PRIVATE COMMUNICATION
        </div>
      </section>
    </main>
  )
}


