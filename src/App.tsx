
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Auth from './Auth'
import { useVoiceCalls, CallOverlay } from './CallManager'
import './App.css'

type Profile = {
  id: string
  username: string
  avatar_url: string | null
  about: string
}

type Chat = {
  id: string
  type: 'direct' | 'group'
  title: string | null
  updated_at: string
  members: string[]
  otherUser?: Profile
}

type Message = {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  message_type: string
  created_at: string
}

type Tab = 'chats' | 'newchat' | 'settings'

type SettingsSection =
  | 'main'
  | 'profile'
  | 'privacy'
  | 'appearance'
  | 'notifications'
  | 'storage'
  | 'devices'
  | 'language'
  | 'help'

const settingsItems: {
  id: SettingsSection
  icon: string
  title: string
  description: string
}[] = [
  {
    id: 'profile',
    icon: '◉',
    title: 'Мой профиль',
    description: 'Имя, аватар и информация',
  },
  {
    id: 'privacy',
    icon: '◇',
    title: 'Приватность и безопасность',
    description: 'Контроль доступа и конфиденциальность',
  },
  {
    id: 'appearance',
    icon: '◐',
    title: 'Оформление',
    description: 'Тема, интерфейс и анимации',
  },
  {
    id: 'notifications',
    icon: '♧',
    title: 'Уведомления и звуки',
    description: 'Сообщения, звонки и сигналы',
  },
  {
    id: 'storage',
    icon: '▤',
    title: 'Данные и хранилище',
    description: 'Медиа и использование памяти',
  },
  {
    id: 'devices',
    icon: '▣',
    title: 'Устройства',
    description: 'Сеансы и подключённые устройства',
  },
  {
    id: 'language',
    icon: '文',
    title: 'Язык',
    description: 'Язык интерфейса',
  },
  {
    id: 'help',
    icon: '?',
    title: 'Помощь',
    description: 'Информация о VOID',
  },
]

function SettingsToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <div className="setting-row">
      <div className="setting-row-text">
        <div className="setting-row-title">{label}</div>
        {description && (
          <div className="setting-row-description">{description}</div>
        )}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`void-switch ${checked ? 'is-on' : ''}`}
        onClick={onChange}
      >
        <span />
      </button>
    </div>
  )
}

function App() {
  const [userId, setUserId] = useState('')
  const [authenticated, setAuthenticated] = useState(false)
  const [loading, setLoading] = useState(true)

  const [chats, setChats] = useState<Chat[]>([])
  const [activeChat, setActiveChat] = useState<Chat | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [message, setMessage] = useState('')

  const [search, setSearch] = useState('')
  const [users, setUsers] = useState<Profile[]>([])
  const [myProfile, setMyProfile] = useState<Profile | null>(null)

  const [tab, setTab] = useState<Tab>('chats')
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>('main')

  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  // Local interface preferences.
  const [showOnline, setShowOnline] = useState(true)
  const [allowCalls, setAllowCalls] = useState(true)
  const [messageNotifications, setMessageNotifications] = useState(true)
  const [callNotifications, setCallNotifications] = useState(true)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [compactMode, setCompactMode] = useState(false)
  const [animations, setAnimations] = useState(true)
  const [language, setLanguage] = useState('ru')

  const voiceCalls = useVoiceCalls(userId)

  useEffect(() => {
    const viewport = window.visualViewport

    if (!viewport) return

    const updateViewport = () => {
      document.documentElement.style.setProperty(
        '--visual-viewport-height',
        `${viewport.height}px`
      )

      document.documentElement.style.setProperty(
        '--visual-viewport-offset-top',
        `${viewport.offsetTop}px`
      )
    }

    updateViewport()

    viewport.addEventListener('resize', updateViewport)
    viewport.addEventListener('scroll', updateViewport)

    return () => {
      viewport.removeEventListener('resize', updateViewport)
      viewport.removeEventListener('scroll', updateViewport)

      document.documentElement.style.removeProperty('--visual-viewport-height')
      document.documentElement.style.removeProperty('--visual-viewport-offset-top')
    }
  }, [])

  const showNotice = (text: string) => {
    setNotice(text)
    window.setTimeout(() => setNotice(''), 4000)
  }

  const navigateTab = (nextTab: Tab) => {
    setTab(nextTab)
    setActiveChat(null)
    setSearch('')
    setUsers([])

    if (nextTab === 'settings') {
      setSettingsSection('main')
    }
  }

  const loadChats = useCallback(async (id: string) => {
    const { data, error } = await supabase
      .from('conversations')
      .select('id, type, title, updated_at, conversation_members(user_id)')
      .order('updated_at', { ascending: false })

    if (error) {
      showNotice('Не удалось загрузить диалоги: ' + error.message)
      return
    }

    const rows = (data ?? []) as any[]

    const otherIds = [...new Set(
      rows.flatMap(row =>
        (row.conversation_members ?? [])
          .map((member: { user_id: string }) => member.user_id)
          .filter((memberId: string) => memberId !== id)
      )
    )] as string[]

    let profiles: Profile[] = []

    if (otherIds.length) {
      const result = await supabase
        .from('profiles')
        .select('id, username, avatar_url, about')
        .in('id', otherIds)

      profiles = (result.data ?? []) as Profile[]
    }

    const mapped: Chat[] = rows.map(row => {
      const members = (row.conversation_members ?? [])
        .map((member: { user_id: string }) => member.user_id)

      return {
        id: row.id,
        type: row.type,
        title: row.title,
        updated_at: row.updated_at,
        members,
        otherUser: profiles.find(profile => members.includes(profile.id)),
      }
    })

    setChats(mapped)
  }, [])

  const loadMessages = useCallback(async (chatId: string) => {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', chatId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })

    if (error) {
      showNotice('Не удалось загрузить сообщения: ' + error.message)
      return
    }

    setMessages((data ?? []) as Message[])
  }, [])

  // Authentication
  useEffect(() => {
    let mounted = true

    async function checkSession() {
      const { data: { session } } = await supabase.auth.getSession()

      if (!mounted) return

      if (session?.user) {
        setUserId(session.user.id)
        setAuthenticated(true)
      } else {
        setAuthenticated(false)
      }

      setLoading(false)
    }

    void checkSession()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!mounted) return

        setUserId(session?.user.id ?? '')
        setAuthenticated(Boolean(session))
        setLoading(false)
      }
    )

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  // Load conversations
  useEffect(() => {
    if (authenticated && userId) {
      void loadChats(userId)
    }
  }, [authenticated, userId, loadChats])

  // Load own profile
  useEffect(() => {
    if (!authenticated || !userId) return

    let cancelled = false

    async function loadProfile() {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, username, avatar_url, about')
        .eq('id', userId)
        .maybeSingle()

      if (cancelled) return

      if (error) {
        showNotice('Не удалось загрузить профиль: ' + error.message)
        return
      }

      setMyProfile(data as Profile | null)
    }

    void loadProfile()

    return () => {
      cancelled = true
    }
  }, [authenticated, userId])

  // Realtime messages
  useEffect(() => {
    if (!activeChat) {
      setMessages([])
      return
    }

    void loadMessages(activeChat.id)

    const channel = supabase
      .channel('messages-' + activeChat.id)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: 'conversation_id=eq.' + activeChat.id,
        },
        payload => {
          const incoming = payload.new as Message

          setMessages(previous =>
            previous.some(item => item.id === incoming.id)
              ? previous
              : [...previous, incoming]
          )
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [activeChat?.id, loadMessages])

  // Search users by username
  async function searchUsers(value: string) {
    setSearch(value)

    const username = value.trim().replace(/^@/, '').toLowerCase()

    if (username.length < 2) {
      setUsers([])
      return
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, avatar_url, about')
      .ilike('username', username + '%')
      .neq('id', userId)
      .limit(20)

    if (error) {
      showNotice('Ошибка поиска: ' + error.message)
      return
    }

    setUsers((data ?? []) as Profile[])
  }

  // Open or create a private conversation
  async function openConversation(profile: Profile) {
    setBusy(true)

    try {
      const existing = chats.find(chat =>
        chat.type === 'direct' &&
        chat.members.includes(profile.id) &&
        chat.members.includes(userId)
      )

      if (existing) {
        setActiveChat(existing)
        setTab('chats')
        setSearch('')
        setUsers([])
        return
      }

      const { data: conversationId, error } = await supabase.rpc(
        'create_direct_conversation',
        { target_user: profile.id }
      )

      if (error) throw error

      const newChat: Chat = {
        id: conversationId,
        type: 'direct',
        title: null,
        updated_at: new Date().toISOString(),
        members: [userId, profile.id],
        otherUser: profile,
      }

      setChats(previous => [
        newChat,
        ...previous.filter(chat => chat.id !== conversationId),
      ])

      setActiveChat(newChat)
      setTab('chats')
      setSearch('')
      setUsers([])
    } catch (error) {
      console.error('Ошибка создания диалога:', error)

      showNotice(
        error instanceof Error
          ? error.message
          : 'Не удалось создать диалог'
      )
    } finally {
      setBusy(false)
    }
  }

  // Send text message
  async function sendMessage(event: React.FormEvent) {
    event.preventDefault()

    const content = message.trim()

    if (!content || !activeChat || busy) return

    setBusy(true)

    const { error } = await supabase
      .from('messages')
      .insert({
        conversation_id: activeChat.id,
        sender_id: userId,
        content,
        message_type: 'text',
      })

    if (error) {
      showNotice('Сообщение не отправлено: ' + error.message)
    } else {
      setMessage('')
    }

    setBusy(false)
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      showNotice('Скопировано')
    } catch {
      showNotice('Не удалось скопировать')
    }
  }

  async function logout() {
    await supabase.auth.signOut()

    setActiveChat(null)
    setChats([])
    setMessages([])
    setMyProfile(null)
    setUsers([])
    setSearch('')
    setTab('chats')
  }

  if (loading) {
    return <div className="void-loading">VOID</div>
  }

  if (!authenticated) {
    return <Auth onComplete={() => setAuthenticated(true)} />
  }

  const chatName = (chat: Chat) =>
    chat.type === 'group'
      ? chat.title || 'Группа'
      : chat.otherUser?.username
        ? '@' + chat.otherUser.username
        : 'Пользователь'

  const sectionTitle: Record<SettingsSection, string> = {
    main: 'Настройки',
    profile: 'Мой профиль',
    privacy: 'Приватность и безопасность',
    appearance: 'Оформление',
    notifications: 'Уведомления и звуки',
    storage: 'Данные и хранилище',
    devices: 'Устройства',
    language: 'Язык',
    help: 'Помощь',
  }

  return (
    <div
      className={`telegram-app ${activeChat ? 'mobile-chat-open' : ''} ${compactMode ? 'compact-mode' : ''} ${!animations ? 'no-animations' : ''}`}
    >
      <aside className="sidebar">
        <div className="top-bar">
          <div className="void-logo">VOID</div>
          <span className="online-status">● PRIVATE</span>
        </div>

        <div className="side-tabs">
          <button
            className={tab === 'chats' ? 'tab-active' : ''}
            onClick={() => navigateTab('chats')}
          >
            Чаты
          </button>

          <button
            className={tab === 'newchat' ? 'tab-active' : ''}
            onClick={() => navigateTab('newchat')}
          >
            Новый чат
          </button>

          <button
            className={tab === 'settings' ? 'tab-active' : ''}
            onClick={() => navigateTab('settings')}
          >
            Настройки
          </button>
        </div>

        {tab === 'chats' && (
          <input
            className="search"
            placeholder="Поиск по диалогам"
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        )}

        {tab === 'newchat' && (
          <input
            className="search"
            placeholder="Поиск по @username"
            value={search}
            onChange={event => void searchUsers(event.target.value)}
          />
        )}

        {tab === 'chats' && (
          <div className="chat-list">
            {chats
              .filter(chat =>
                chatName(chat).toLowerCase().includes(search.toLowerCase())
              )
              .map(chat => (
                <button
                  className={`chat-item ${activeChat?.id === chat.id ? 'selected' : ''}`}
                  key={chat.id}
                  onClick={() => setActiveChat(chat)}
                >
                  <div className="avatar">
                    {chatName(chat)[0]?.toUpperCase()}
                  </div>

                  <div className="chat-info">
                    <div className="chat-title">{chatName(chat)}</div>
                    <div className="chat-preview">
                      {chat.type === 'group' ? 'Группа' : 'Личный диалог'}
                    </div>
                  </div>
                </button>
              ))}

            {chats.length === 0 && (
              <div className="empty-sidebar">
                Здесь пока нет диалогов.
                <br />
                Нажми «Новый чат», чтобы найти пользователя.
              </div>
            )}

            {chats.length > 0 &&
              !chats.some(chat =>
                chatName(chat).toLowerCase().includes(search.toLowerCase())
              ) && (
                <div className="empty-sidebar">
                  Диалоги не найдены.
                </div>
              )}
          </div>
        )}

        {tab === 'newchat' && (
          <div className="chat-list">
            {!search.trim() && (
              <div className="empty-sidebar">
                <div className="new-chat-icon">＋</div>
                <strong>Новый диалог</strong>
                <p>
                  Найди пользователя по имени или username.
                  Добавлять номер телефона в VOID не нужно.
                </p>
              </div>
            )}

            {search.trim() && search.trim().length < 2 && (
              <div className="empty-sidebar">
                Введи минимум два символа.
              </div>
            )}

            {users.map(profile => (
              <button
                className="chat-item"
                key={profile.id}
                onClick={() => void openConversation(profile)}
                disabled={busy}
              >
                <div className="avatar">
                  {profile.username[0]?.toUpperCase() || 'V'}
                </div>

                <div className="chat-info">
                  <div className="chat-title">@{profile.username}</div>
                  <div className="chat-preview">
                    {profile.about || 'Пользователь VOID'}
                  </div>
                </div>
              </button>
            ))}

            {search.trim().length >= 2 && users.length === 0 && (
              <div className="empty-sidebar">
                Пользователи не найдены или поиск ещё выполняется.
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="settings-menu">
            <div className="settings-user-card">
              <div className="settings-avatar">
                {myProfile?.avatar_url ? (
                  <img src={myProfile.avatar_url} alt="Аватар" />
                ) : (
                  myProfile?.username?.[0]?.toUpperCase() || 'V'
                )}
              </div>

              <div className="settings-user-name">
                {myProfile?.username
                  ? '@' + myProfile.username
                  : 'Аккаунт VOID'}
              </div>

              <div className="settings-user-id">
                VOID ID · {userId.slice(0, 8).toUpperCase()}
              </div>
            </div>

            <button
              className={`settings-nav-item ${settingsSection === 'main' ? 'active' : ''}`}
              onClick={() => setSettingsSection('main')}
            >
              <span className="settings-nav-icon">⌂</span>
              <span>Обзор настроек</span>
              <span className="settings-chevron">›</span>
            </button>

            <div className="settings-group-label">АККАУНТ И ПРИВАТНОСТЬ</div>

            {settingsItems.slice(0, 2).map(item => (
              <button
                key={item.id}
                className={`settings-nav-item ${settingsSection === item.id ? 'active' : ''}`}
                onClick={() => setSettingsSection(item.id)}
              >
                <span className="settings-nav-icon">{item.icon}</span>
                <span>{item.title}</span>
                <span className="settings-chevron">›</span>
              </button>
            ))}

            <div className="settings-group-label">ПЕРСОНАЛИЗАЦИЯ</div>

            {settingsItems.slice(2, 4).map(item => (
              <button
                key={item.id}
                className={`settings-nav-item ${settingsSection === item.id ? 'active' : ''}`}
                onClick={() => setSettingsSection(item.id)}
              >
                <span className="settings-nav-icon">{item.icon}</span>
                <span>{item.title}</span>
                <span className="settings-chevron">›</span>
              </button>
            ))}

            <div className="settings-group-label">ДОПОЛНИТЕЛЬНО</div>

            {settingsItems.slice(4).map(item => (
              <button
                key={item.id}
                className={`settings-nav-item ${settingsSection === item.id ? 'active' : ''}`}
                onClick={() => setSettingsSection(item.id)}
              >
                <span className="settings-nav-icon">{item.icon}</span>
                <span>{item.title}</span>
                <span className="settings-chevron">›</span>
              </button>
            ))}

            <button className="logout-button" onClick={() => void logout()}>
              Выйти из аккаунта
            </button>
          </div>
        )}

        <div className="sidebar-bottom">
          <span className="void-logo">VOID</span>
          <span>Private communication</span>
        </div>
      </aside>

      <main className="chat-window">
        {activeChat && tab === 'chats' ? (
          <>
            <header className="chat-header">
              <button
                className="mobile-back-button"
                type="button"
                onClick={() => setActiveChat(null)}
                aria-label="Назад к чатам"
              >
                ‹
              </button>

              <div className="header-person">
                <div className="avatar">
                  {chatName(activeChat)[0]?.toUpperCase()}
                </div>

                <div>
                  <div className="chat-title">{chatName(activeChat)}</div>
                  <div className="chat-preview">VOID messenger</div>
                </div>
              </div>

              <div className="header-buttons">
                <button
                  title="Аудиозвонок"
                  disabled={
                    activeChat.type !== 'direct' || !allowCalls
                  }
                  onClick={() => void voiceCalls.startCall(activeChat)}
                >
                  ☎
                </button>

                <button
                  title="Информация"
                  onClick={() => showNotice('Информация о диалоге')}
                >
                  ⓘ
                </button>
              </div>
            </header>

            <section className="messages">
              {messages.length === 0 && (
                <div className="empty-messages">
                  Это начало вашей переписки.
                </div>
              )}

              {messages.map(item => (
                <div
                  key={item.id}
                  className={`message ${item.sender_id === userId ? 'outgoing' : ''}`}
                >
                  <div>{item.content}</div>

                  <span className="message-time">
                    {new Date(item.created_at).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </section>

            {notice && (
              <div className="notice" onClick={() => setNotice('')}>
                {notice} ×
              </div>
            )}

            <form className="message-composer" onSubmit={sendMessage}>
              <input
                className="message-input"
                placeholder="Написать сообщение..."
                value={message}
                onChange={event => setMessage(event.target.value)}
              />

              <button
                className="send-button"
                type="submit"
                disabled={busy || !message.trim()}
              >
                ↑
              </button>
            </form>
          </>
        ) : tab === 'settings' ? (
          <section className="settings-workspace">
            <div className="settings-workspace-header">
              <div className="settings-eyebrow">VOID CONTROL CENTER</div>
              <h1>{sectionTitle[settingsSection]}</h1>
              <p>Управление аккаунтом и приложением VOID.</p>
            </div>

            {settingsSection === 'main' && (
              <div className="settings-content-grid">
                <button
                  className="settings-feature-card"
                  onClick={() => setSettingsSection('profile')}
                >
                  <span>◉</span>
                  <strong>Мой профиль</strong>
                  <small>Управление данными аккаунта</small>
                </button>

                <button
                  className="settings-feature-card"
                  onClick={() => setSettingsSection('privacy')}
                >
                  <span>◇</span>
                  <strong>Безопасность</strong>
                  <small>Приватность и доступ</small>
                </button>

                <button
                  className="settings-feature-card"
                  onClick={() => setSettingsSection('appearance')}
                >
                  <span>◐</span>
                  <strong>Оформление</strong>
                  <small>Настрой внешний вид VOID</small>
                </button>

                <button
                  className="settings-feature-card"
                  onClick={() => setSettingsSection('notifications')}
                >
                  <span>♧</span>
                  <strong>Уведомления</strong>
                  <small>Звуки и оповещения</small>
                </button>
              </div>
            )}

            {settingsSection === 'profile' && (
              <div className="settings-card">
                <div className="profile-large-avatar">
                  {myProfile?.avatar_url ? (
                    <img src={myProfile.avatar_url} alt="Аватар" />
                  ) : (
                    myProfile?.username?.[0]?.toUpperCase() || 'V'
                  )}
                </div>

                <div className="profile-detail">
                  <span>USERNAME</span>
                  <strong>
                    {myProfile?.username
                      ? '@' + myProfile.username
                      : 'Не задан'}
                  </strong>
                </div>

                <div className="profile-detail">
                  <span>VOID ID</span>
                  <strong>{userId}</strong>
                  <button
                    className="small-action"
                    onClick={() => void copyText(userId)}
                  >
                    Копировать ID
                  </button>
                </div>

                <div className="profile-detail">
                  <span>О СЕБЕ</span>
                  <strong>{myProfile?.about || 'Описание не добавлено'}</strong>
                </div>

                <div className="settings-info">
                  Редактирование имени, описания и аватара подключим отдельно
                  после проверки ограничений профиля в базе данных.
                </div>
              </div>
            )}

            {settingsSection === 'privacy' && (
              <div className="settings-card">
                <div className="settings-info warning-info">
                  Это предварительные переключатели интерфейса. Они пока не
                  изменяют серверные правила доступа и видимость данных.
                </div>

                <SettingsToggle
                  label="Показывать статус онлайн"
                  description="Локальный переключатель интерфейса"
                  checked={showOnline}
                  onChange={() => setShowOnline(value => !value)}
                />

                <SettingsToggle
                  label="Разрешить аудиозвонки"
                  description="Управление кнопкой звонка в интерфейсе"
                  checked={allowCalls}
                  onChange={() => setAllowCalls(value => !value)}
                />
              </div>
            )}

            {settingsSection === 'appearance' && (
              <div className="settings-card">
                <div className="appearance-preview">
                  <div className="appearance-preview-logo">VOID</div>
                  <span>Dark ultraviolet</span>
                  <small>Текущая тема</small>
                </div>

                <SettingsToggle
                  label="Компактный режим"
                  description="Уменьшить расстояния между элементами"
                  checked={compactMode}
                  onChange={() => setCompactMode(value => !value)}
                />

                <SettingsToggle
                  label="Анимации интерфейса"
                  description="Плавные переходы и эффекты"
                  checked={animations}
                  onChange={() => setAnimations(value => !value)}
                />
              </div>
            )}

            {settingsSection === 'notifications' && (
              <div className="settings-card">
                <SettingsToggle
                  label="Уведомления о сообщениях"
                  description="Настройка интерфейсного предпочтения"
                  checked={messageNotifications}
                  onChange={() =>
                    setMessageNotifications(value => !value)
                  }
                />

                <SettingsToggle
                  label="Уведомления о звонках"
                  checked={callNotifications}
                  onChange={() => setCallNotifications(value => !value)}
                />

                <SettingsToggle
                  label="Звуки приложения"
                  description="Предпочтение для звуковых сигналов"
                  checked={soundEnabled}
                  onChange={() => setSoundEnabled(value => !value)}
                />

                <div className="settings-info">
                  Фактическую доставку push-уведомлений подключим отдельно.
                  Для неё понадобится серверная инфраструктура и разрешение
                  браузера.
                </div>
              </div>
            )}

            {settingsSection === 'storage' && (
              <div className="settings-card">
                <div className="storage-visual">
                  <div>
                    <strong>Хранилище VOID</strong>
                    <span>Медиа и документы</span>
                  </div>
                  <div className="storage-icon">▤</div>
                </div>

                <div className="settings-info">
                  Управление загруженными фото, видео, голосовыми сообщениями
                  и файлами появится после подключения медиа-хранилища.
                </div>
              </div>
            )}

            {settingsSection === 'devices' && (
              <div className="settings-card">
                <div className="device-item">
                  <span className="device-icon">▣</span>
                  <div>
                    <strong>Текущий сеанс</strong>
                    <span>Этот браузер · Аккаунт авторизован</span>
                  </div>
                  <span className="device-current">АКТИВЕН</span>
                </div>

                <div className="settings-info">
                  Управление другими устройствами и завершение отдельных
                  сеансов подключим через серверную проверку сессий.
                </div>
              </div>
            )}

            {settingsSection === 'language' && (
              <div className="settings-card">
                <label className="setting-row">
                  <div className="setting-row-text">
                    <div className="setting-row-title">
                      Язык интерфейса
                    </div>
                    <div className="setting-row-description">
                      Выбери предпочтительный язык
                    </div>
                  </div>

                  <select
                    className="settings-select"
                    value={language}
                    onChange={event => setLanguage(event.target.value)}
                  >
                    <option value="ru">Русский</option>
                    <option value="en">English</option>
                    <option value="pl">Polski</option>
                    <option value="uk">Українська</option>
                  </select>
                </label>

                <div className="settings-info">
                  Пока выбор сохраняется только в состоянии текущей страницы.
                  Полный перевод интерфейса будет отдельным этапом.
                </div>
              </div>
            )}

            {settingsSection === 'help' && (
              <div className="settings-card">
                <div className="help-logo">VOID</div>
                <h2>Приватная связь без лишних данных.</h2>
                <p>
                  VOID — анонимный мессенджер с регистрацией по собственному
                  идентификатору аккаунта.
                </p>

                <div className="profile-detail">
                  <span>ВЕРСИЯ</span>
                  <strong>Early Access</strong>
                </div>

                <div className="profile-detail">
                  <span>АККАУНТ</span>
                  <strong>{userId.slice(0, 8).toUpperCase()}</strong>
                </div>
              </div>
            )}

            {notice && (
              <div className="notice" onClick={() => setNotice('')}>
                {notice} ×
              </div>
            )}
          </section>
        ) : tab === 'newchat' ? (
          <div className="welcome-screen">
            <div className="welcome-logo">VOID</div>
            <h1>Новый диалог</h1>
            <p>
              Найди пользователя по username и начни приватную переписку.
            </p>
          </div>
        ) : (
          <div className="welcome-screen">
            <div className="welcome-logo">VOID</div>
            <h1>Твоя приватная связь</h1>
            <p>
              Выбери диалог или создай новый по username.
            </p>
          </div>
        )}
      </main>

      <CallOverlay
        {...voiceCalls}
        userId={userId}
        peerName={activeChat?.otherUser?.username ?? 'Пользователь VOID'}
      />
    </div>
  )
}

export default App
