import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase } from './lib/supabase'
import EmojiPicker, { type VoidEmoji } from './EmojiPicker'
import './ProfileEditor.css'

type EditableProfile = {
  id: string
  username: string
  first_name?: string | null
  last_name?: string | null
  avatar_url: string | null
  about: string
  profile_emoji?: string | null
  profile_theme?: string | null
  profile_background_url?: string | null
  profile_accent?: string | null
}

type Props = {
  userId: string
  profile: EditableProfile | null
  onSaved: (profile: EditableProfile) => void
  onNotice: (message: string) => void
}

const profileThemes = [
  { id: 'violet', label: 'Ultraviolet', accent: '#9b79ff', background: 'linear-gradient(135deg, #332064 0%, #753bd1 48%, #e08bcb 100%)' },
  { id: 'ocean', label: 'Ocean', accent: '#47bce8', background: 'linear-gradient(135deg, #123b62 0%, #1679a4 52%, #70d7cf 100%)' },
  { id: 'sunset', label: 'Sunset', accent: '#ff9c6e', background: 'linear-gradient(135deg, #64264f 0%, #ca5b65 52%, #ffb36b 100%)' },
  { id: 'emerald', label: 'Emerald', accent: '#54d4a3', background: 'linear-gradient(135deg, #174b42 0%, #18846e 52%, #8ad9a5 100%)' },
  { id: 'rose', label: 'Rose', accent: '#f48bb8', background: 'linear-gradient(135deg, #522747 0%, #a34a82 52%, #f6a4b8 100%)' },
  { id: 'graphite', label: 'Graphite', accent: '#b2b4c6', background: 'linear-gradient(135deg, #292b39 0%, #555b70 52%, #a3a6b8 100%)' },
]

function imagePreview(file: File | null, current: string | null | undefined) {
  return file ? URL.createObjectURL(file) : current || ''
}

export default function ProfileEditor({ userId, profile, onSaved, onNotice }: Props) {
  const [username, setUsername] = useState(profile?.username ?? '')
  const [firstName, setFirstName] = useState(profile?.first_name ?? '')
  const [lastName, setLastName] = useState(profile?.last_name ?? '')
  const [about, setAbout] = useState(profile?.about ?? '')
  const [profileEmoji, setProfileEmoji] = useState(profile?.profile_emoji ?? '')
  const [theme, setTheme] = useState(profile?.profile_theme ?? 'violet')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [backgroundFile, setBackgroundFile] = useState<File | null>(null)
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setUsername(profile?.username ?? '')
    setFirstName(profile?.first_name ?? '')
    setLastName(profile?.last_name ?? '')
    setAbout(profile?.about ?? '')
    setProfileEmoji(profile?.profile_emoji ?? '')
    setTheme(profile?.profile_theme ?? 'violet')
    setAvatarFile(null)
    setBackgroundFile(null)
  }, [profile?.id, profile?.username, profile?.first_name, profile?.last_name, profile?.about, profile?.profile_emoji, profile?.profile_theme])

  const selectedTheme = profileThemes.find(item => item.id === theme) ?? profileThemes[0]
  const avatarPreview = useMemo(() => imagePreview(avatarFile, profile?.avatar_url), [avatarFile, profile?.avatar_url])
  const backgroundPreview = useMemo(() => imagePreview(backgroundFile, profile?.profile_background_url), [backgroundFile, profile?.profile_background_url])

  useEffect(() => {
    return () => {
      if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview)
      if (backgroundPreview.startsWith('blob:')) URL.revokeObjectURL(backgroundPreview)
    }
  }, [avatarPreview, backgroundPreview])

  function validateImage(file: File, maxBytes: number) {
    if (!file.type.startsWith('image/')) {
      onNotice('Можно загружать только изображения')
      return false
    }
    if (file.size > maxBytes) {
      onNotice(`Файл слишком большой. Максимум ${(maxBytes / 1024 / 1024).toFixed(0)} МБ`)
      return false
    }
    return true
  }

  async function uploadImage(file: File, kind: 'avatar' | 'background') {
    const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg'
    const path = `${userId}/${kind}/${crypto.randomUUID()}.${extension}`
    const { error } = await supabase.storage
      .from('void-profile-media')
      .upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' })

    if (error) throw error

    const { data } = supabase.storage.from('void-profile-media').getPublicUrl(path)
    return data.publicUrl
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (saving) return

    const cleanUsername = username.trim().replace(/^@/, '').toLowerCase()
    if (!/^[a-z0-9_]{3,32}$/.test(cleanUsername)) {
      onNotice('Username: 3–32 символа, только латинские буквы, цифры и _')
      return
    }

    setSaving(true)

    try {
      if (cleanUsername !== (profile?.username ?? '').toLowerCase()) {
        const { data: existing, error: usernameError } = await supabase
          .from('profiles')
          .select('id')
          .ilike('username', cleanUsername)
          .neq('id', userId)
          .maybeSingle()

        if (usernameError) throw usernameError
        if (existing) {
          onNotice('Этот username уже занят')
          setSaving(false)
          return
        }
      }

      let avatarUrl = profile?.avatar_url ?? null
      let backgroundUrl = profile?.profile_background_url ?? null

      if (avatarFile) avatarUrl = await uploadImage(avatarFile, 'avatar')
      if (backgroundFile) backgroundUrl = await uploadImage(backgroundFile, 'background')

      const { data, error } = await supabase
        .from('profiles')
        .update({
          username: cleanUsername,
          first_name: firstName.trim() || null,
          last_name: lastName.trim() || null,
          about: about.trim(),
          avatar_url: avatarUrl,
          profile_emoji: profileEmoji || null,
          profile_theme: theme,
          profile_background_url: backgroundUrl,
          profile_accent: selectedTheme.accent,
        })
        .eq('id', userId)
        .select('id, username, first_name, last_name, avatar_url, about, profile_emoji, profile_theme, profile_background_url, profile_accent')
        .single()

      if (error) throw error

      onSaved(data as EditableProfile)
      setAvatarFile(null)
      setBackgroundFile(null)
      onNotice('Профиль сохранён')
    } catch (error) {
      console.error('Profile save error:', error)
      onNotice(error instanceof Error ? error.message : 'Не удалось сохранить профиль')
    } finally {
      setSaving(false)
    }
  }

  function selectEmoji(emoji: VoidEmoji) {
    setProfileEmoji(emoji.src)
    setEmojiPickerOpen(false)
  }

  return (
    <form className="void-profile-editor" onSubmit={saveProfile}>
      <div
        className="void-profile-editor-cover"
        style={{
          backgroundImage: backgroundPreview
            ? `linear-gradient(180deg, rgba(10,8,20,.05), rgba(10,8,20,.55)), url("${backgroundPreview}")`
            : selectedTheme.background,
        }}
      >
        <div className="void-profile-editor-cover-label">ПРЕДПРОСМОТР ПРОФИЛЯ</div>
        <div className="void-profile-editor-preview-row">
          <div className="void-profile-editor-avatar">
            {avatarPreview ? <img src={avatarPreview} alt="Предпросмотр аватара" /> : (firstName || username || 'V')[0].toUpperCase()}
          </div>
          <div className="void-profile-editor-preview-name">
            <strong>{firstName || username || 'Твой профиль'}</strong>
            <span>@{username.replace(/^@/, '')}</span>
          </div>
          {profileEmoji && <img className="void-profile-editor-emoji" src={profileEmoji} alt="Эмодзи профиля" />}
        </div>
      </div>

      <div className="void-profile-editor-body">
        <div className="void-profile-editor-section-title">ЛИЧНАЯ ИНФОРМАЦИЯ</div>

        <div className="void-profile-editor-upload-grid">
          <label className="void-profile-upload-button">
            <span>＋</span>
            <strong>Аватар</strong>
            <small>PNG, JPG, GIF, WebP · до 8 МБ</small>
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={event => {
              const file = event.target.files?.[0]
              if (file && validateImage(file, 8 * 1024 * 1024)) setAvatarFile(file)
              event.currentTarget.value = ''
            }} />
          </label>
          <label className="void-profile-upload-button">
            <span>▧</span>
            <strong>Обложка профиля</strong>
            <small>PNG, JPG, GIF, WebP · до 10 МБ</small>
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={event => {
              const file = event.target.files?.[0]
              if (file && validateImage(file, 10 * 1024 * 1024)) setBackgroundFile(file)
              event.currentTarget.value = ''
            }} />
          </label>
        </div>

        <label className="void-profile-field-control">
          <span>Имя</span>
          <input value={firstName} maxLength={50} onChange={event => setFirstName(event.target.value)} placeholder="Твоё имя" />
        </label>

        <label className="void-profile-field-control">
          <span>Фамилия</span>
          <input value={lastName} maxLength={50} onChange={event => setLastName(event.target.value)} placeholder="Фамилия (необязательно)" />
        </label>

        <label className="void-profile-field-control">
          <span>@username</span>
          <input value={username} maxLength={32} onChange={event => setUsername(event.target.value)} placeholder="username" autoCapitalize="none" />
          <small>3–32 символа: латиница, цифры и нижнее подчёркивание.</small>
        </label>

        <label className="void-profile-field-control">
          <span>О себе</span>
          <textarea value={about} maxLength={160} rows={3} onChange={event => setAbout(event.target.value)} placeholder="Расскажи немного о себе..." />
          <small>{about.length}/160</small>
        </label>

        <div className="void-profile-editor-section-title">ЭМОДЗИ РЯДОМ С ИМЕНЕМ</div>
        <div className="void-profile-emoji-control">
          <div className="void-profile-emoji-current">
            {profileEmoji ? <img src={profileEmoji} alt="Выбранный эмодзи" /> : <span>＋</span>}
          </div>
          <button type="button" className="void-profile-secondary-button" onClick={() => setEmojiPickerOpen(value => !value)}>
            {profileEmoji ? 'Изменить эмодзи' : 'Выбрать эмодзи'}
          </button>
          {profileEmoji && <button type="button" className="void-profile-clear-button" onClick={() => setProfileEmoji('')}>Убрать</button>}
        </div>
        {emojiPickerOpen && <EmojiPicker value={profileEmoji} onSelect={selectEmoji} onClose={() => setEmojiPickerOpen(false)} />}

        <div className="void-profile-editor-section-title">ЦВЕТ И ФОН ПРОФИЛЯ</div>
        <div className="void-profile-theme-grid">
          {profileThemes.map(item => (
            <button
              type="button"
              key={item.id}
              className={`void-profile-theme-option ${theme === item.id ? 'selected' : ''}`}
              style={{ background: item.background }}
              onClick={() => setTheme(item.id)}
              title={item.label}
              aria-label={item.label}
            >
              <span>{theme === item.id ? '✓' : ''}</span>
              <small>{item.label}</small>
            </button>
          ))}
        </div>

        <div className="void-profile-editor-actions">
          <button type="submit" className="void-profile-save-button" disabled={saving}>
            {saving ? 'Сохраняем…' : 'Сохранить профиль'}
          </button>
        </div>
      </div>
    </form>
  )
}
