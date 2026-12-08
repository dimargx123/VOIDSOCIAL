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

function App() {
  const [userId, setUserId] = useState('')
  const [authenticated, setAuthenticated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [chats, setChats] = useState<Chat[]>([])
  const [activeChat, setActiveChat] = useState<Chat | null>(null)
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
  const [messages, setMessages] = useState<Message[]>([])
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const [users, setUsers] = useState<Profile[]>([])
  const [tab, setTab] = useState<'chats' | 'contacts' | 'settings'>('chats')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const voiceCalls = useVoiceCalls(userId)

  const showNotice = (text: string) => {
    setNotice(text)
    window.setTimeout(() => setNotice(''), 4000)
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

    checkSession()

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

  useEffect(() => {
    if (authenticated && userId) loadChats(userId)
  }, [authenticated, userId, loadChats])

  useEffect(() => {
    if (!activeChat) {
      setMessages([])
      return
    }

    loadMessages(activeChat.id)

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
      supabase.removeChannel(channel)
    }
  }, [activeChat?.id, loadMessages])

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

  async function logout() {
    await supabase.auth.signOut()
    setActiveChat(null)
    setChats([])
    setMessages([])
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

  return (
    <div className={`telegram-app ${activeChat ? "mobile-chat-open" : ""}`}>
      <aside className="sidebar">
        <div className="top-bar">
          <div className="void-logo">VOID</div>
          <span className="online-status">● ONLINE</span>
        </div>

        <div className="side-tabs">
          <button className={tab === 'chats' ? 'tab-active' : ''} onClick={() => setTab('chats')}>Чаты</button>
          <button className={tab === 'contacts' ? 'tab-active' : ''} onClick={() => setTab('contacts')}>Контакты</button>
          <button className={tab === 'settings' ? 'tab-active' : ''} onClick={() => setTab('settings')}>Настройки</button>
        </div>

        {tab !== 'settings' && (
          <input
            className="search"
            placeholder="Поиск по @username"
            value={search}
            onChange={event => searchUsers(event.target.value)}
          />
        )}

        {tab === 'chats' && (
          <div className="chat-list">
            {search.trim() && users.map(profile => (
              <button className="chat-item" key={profile.id} onClick={() => openConversation(profile)} disabled={busy}>
                <div className="avatar">{profile.username[0]?.toUpperCase()}</div>
                <div className="chat-info">
                  <div className="chat-title">@{profile.username}</div>
                  <div className="chat-preview">Найти пользователя</div>
                </div>
              </button>
            ))}

            {chats.filter(chat =>
              chatName(chat).toLowerCase().includes(search.toLowerCase())
            ).map(chat => (
              <button
                className={`chat-item ${activeChat?.id === chat.id ? 'selected' : ''}`}
                key={chat.id}
                onClick={() => {
  console.log("CHAT CLICKED:", chat.id)
  setActiveChat(chat)
}}
              >
                <div className="avatar">{chatName(chat)[0]?.toUpperCase()}</div>
                <div className="chat-info">
                  <div className="chat-title">{chatName(chat)}</div>
                  <div className="chat-preview">{chat.type === 'group' ? 'Группа' : 'Личный диалог'}</div>
                </div>
              </button>
            ))}

            {chats.length === 0 && !search && (
              <div className="empty-sidebar">
                Здесь пока нет диалогов.<br />
                Найди пользователя по @username.
              </div>
            )}
          </div>
        )}

        {tab === 'contacts' && (
          <div className="chat-list">
            {users.map(profile => (
              <button className="chat-item" key={profile.id} onClick={() => openConversation(profile)} disabled={busy}>
                <div className="avatar">{profile.username[0]?.toUpperCase()}</div>
                <div className="chat-info">
                  <div className="chat-title">@{profile.username}</div>
                  <div className="chat-preview">{profile.about || 'Пользователь VOID'}</div>
                </div>
              </button>
            ))}
            {!users.length && <div className="empty-sidebar">Введи username в поиске выше.</div>}
          </div>
        )}

        {tab === 'settings' && (
          <div className="settings-panel">
            <div className="settings-avatar">V</div>
            <div className="settings-title">Твой аккаунт</div>
            <div className="settings-muted">{userId}</div>
            <button className="logout-button" onClick={logout}>Выйти из аккаунта</button>
          </div>
        )}

        <div className="sidebar-bottom">
          <span className="void-logo">VOID</span>
          <span>Private communication</span>
        </div>
      </aside>

      <main className="chat-window">
        {activeChat ? (
          <>
            <header className="chat-header">
              <button
                className="mobile-back-button"
                type="button"
                onClick={() => setActiveChat(null)}
                aria-label="Назад к чатам"
              >‹</button>
              <div className="header-person">
                <div className="avatar">{chatName(activeChat)[0]?.toUpperCase()}</div>
                <div>
                  <div className="chat-title">{chatName(activeChat)}</div>
                  <div className="chat-preview">VOID messenger</div>
                </div>
              </div>
              <div className="header-buttons">
                <button
  title="Аудиозвонок"
  disabled={activeChat.type !== 'direct'}
  onClick={() => void voiceCalls.startCall(activeChat)}
>
  ☎
</button>
                <button title="Информация" onClick={() => showNotice('Информация о диалоге')}>ⓘ</button>
              </div>
            </header>

            <section className="messages">
              {messages.length === 0 && (
                <div className="empty-messages">Это начало вашей переписки.</div>
              )}

              {messages.map(item => (
                <div key={item.id} className={`message ${item.sender_id === userId ? 'outgoing' : ''}`}>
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

            {notice && <div className="notice" onClick={() => setNotice('')}>{notice} ×</div>}

            <form className="message-composer" onSubmit={sendMessage}>
              <input
                className="message-input"
                placeholder="Написать сообщение..."
                value={message}
                onChange={event => setMessage(event.target.value)}
              />
              <button className="send-button" type="submit" disabled={busy || !message.trim()}>↑</button>
            </form>
          </>
        ) : (
          <div className="welcome-screen">
            <div className="welcome-logo">VOID</div>
            <h1>Твоя приватная связь</h1>
            <p>Выбери диалог или найди пользователя по username.</p>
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



