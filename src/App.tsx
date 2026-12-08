import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import Auth from './Auth'
import ProfileEditor from './ProfileEditor'
import { useVoiceCalls, CallOverlay } from './CallManager'
import './App.css'

type Profile = {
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

type Chat = {
  id: string
  type: 'direct' | 'group'
  title: string | null
  updated_at: string
  members: string[]
  otherUser?: Profile
  lastMessage?: string
  lastMessageAt?: string
}

type Message = {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  message_type: string
  created_at: string
}

type MessageMediaPayload = {
  storage_path: string
  file_name: string
  mime_type: string
  size: number
  caption?: string
}

const MESSAGE_MEDIA_BUCKET = 'void-message-media'
const MAX_MESSAGE_MEDIA_BYTES = 100 * 1024 * 1024

function parseMessageMedia(content: string): MessageMediaPayload | null {
  try {
    const value = JSON.parse(content) as Partial<MessageMediaPayload>
    if (
      typeof value.storage_path === 'string' &&
      typeof value.file_name === 'string' &&
      typeof value.mime_type === 'string'
    ) {
      return {
        storage_path: value.storage_path,
        file_name: value.file_name,
        mime_type: value.mime_type,
        size: Number(value.size ?? 0),
        caption: typeof value.caption === 'string' ? value.caption : '',
      }
    }
  } catch {
    // Older text messages are not JSON media payloads.
  }
  return null
}

function getMessageMediaType(file: File): 'image' | 'video' | 'audio' | 'file' {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  if (file.type.startsWith('audio/')) return 'audio'
  return 'file'
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}

type ChatUserState = {
  user_id: string
  conversation_id: string
  cleared_at: string | null
  is_hidden: boolean
  is_blocked: boolean
}

type ChannelRole = 'owner' | 'admin' | 'subscriber'

type PresencePayload = {
  user_id: string
  username?: string
  show_online?: boolean
}

type ThemeName = 'ultraviolet' | 'midnight' | 'ocean' | 'emerald' | 'rose' | 'graphite'

type VoidChannel = {
  id: string
  owner_id: string
  name: string
  username: string | null
  description: string
  avatar_url: string | null
  is_public: boolean
  created_at: string
  role: ChannelRole | null
  subscriber_count?: number
}

type VoidChannelPost = {
  id: string
  channel_id: string
  author_id: string
  content: string
  created_at: string
  edited_at: string | null
}

type VoidChannelMember = {
  channel_id: string
  user_id: string
  role: ChannelRole
  username: string
  avatar_url: string | null
}

type Tab = 'chats' | 'newchat' | 'channels' | 'settings'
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

type PrivacyPreferences = {
  showOnline: boolean
  showLastSeen: boolean
  profileDiscoverable: boolean
  readReceipts: boolean
  allowCalls: boolean
  allowUnknownMessages: boolean
  hideMessagePreview: boolean
}

const themePresets: Record<ThemeName, { label: string; accent: string; incoming: string; outgoing: string }> = {
  ultraviolet: { label: 'Ultraviolet', accent: '#8957ff', incoming: '#1b1928', outgoing: 'linear-gradient(120deg, #7544dc, #5630a8)' },
  midnight: { label: 'Midnight', accent: '#8b94ff', incoming: '#1b1d2b', outgoing: 'linear-gradient(120deg, #555fc5, #343d91)' },
  ocean: { label: 'Ocean', accent: '#35a9e8', incoming: '#17232d', outgoing: 'linear-gradient(120deg, #238bb9, #155b88)' },
  emerald: { label: 'Emerald', accent: '#35c79a', incoming: '#172722', outgoing: 'linear-gradient(120deg, #169b75, #11674f)' },
  rose: { label: 'Rose', accent: '#f078a7', incoming: '#2a1b29', outgoing: 'linear-gradient(120deg, #bd4d85, #81325c)' },
  graphite: { label: 'Graphite', accent: '#a5a5b5', incoming: '#22232a', outgoing: 'linear-gradient(120deg, #626675, #3f4350)' },
}

const defaultPrivacy: PrivacyPreferences = {
  showOnline: false,
  showLastSeen: false,
  profileDiscoverable: true,
  readReceipts: false,
  allowCalls: true,
  allowUnknownMessages: true,
  hideMessagePreview: true,
}

const settingsItems: {
  id: SettingsSection
  icon: string
  title: string
}[] = [
  { id: 'profile', icon: '◉', title: 'Мой профиль' },
  { id: 'privacy', icon: '◇', title: 'Приватность и безопасность' },
  { id: 'appearance', icon: '◐', title: 'Оформление' },
  { id: 'notifications', icon: '♧', title: 'Уведомления и звуки' },
  { id: 'storage', icon: '▤', title: 'Данные и хранилище' },
  { id: 'devices', icon: '▣', title: 'Устройства' },
  { id: 'language', icon: '文', title: 'Язык' },
  { id: 'help', icon: '?', title: 'Помощь' },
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
        {description && <div className="setting-row-description">{description}</div>}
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
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({})
  const [recordingVoice, setRecordingVoice] = useState(false)
  const attachmentInputRef = useRef<HTMLInputElement | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const voiceChunksRef = useRef<Blob[]>([])
  const [search, setSearch] = useState('')
  const [users, setUsers] = useState<Profile[]>([])
  const [myProfile, setMyProfile] = useState<Profile | null>(null)
  const [chatStates, setChatStates] = useState<Record<string, ChatUserState>>({})
  const [chatActionsOpen, setChatActionsOpen] = useState(false)
  const [presenceByUser, setPresenceByUser] = useState<Record<string, PresencePayload>>({})
  const [peerTyping, setPeerTyping] = useState(false)
  const [peerLastReadAt, setPeerLastReadAt] = useState<string | null>(null)
  const presenceChannelRef = useRef<any>(null)
  const typingChannelRef = useRef<any>(null)
  const typingTimeoutRef = useRef<number | null>(null)
  const peerTypingTimeoutRef = useRef<number | null>(null)
  const lastTypingBroadcastRef = useRef(0)

  const [channels, setChannels] = useState<VoidChannel[]>([])
  const [activeChannel, setActiveChannel] = useState<VoidChannel | null>(null)
  const [channelPosts, setChannelPosts] = useState<VoidChannelPost[]>([])
  const [channelMembers, setChannelMembers] = useState<VoidChannelMember[]>([])
  const [showCreateChannel, setShowCreateChannel] = useState(false)
  const [showChannelManagement, setShowChannelManagement] = useState(false)
  const [channelName, setChannelName] = useState('')
  const [channelUsername, setChannelUsername] = useState('')
  const [channelDescription, setChannelDescription] = useState('')
  const [channelIsPublic, setChannelIsPublic] = useState(true)
  const [channelAvatarFile, setChannelAvatarFile] = useState<File | null>(null)
  const [channelPostText, setChannelPostText] = useState('')
  const [channelInviteUsername, setChannelInviteUsername] = useState('')
  const [channelAdminUsername, setChannelAdminUsername] = useState('')
  const [channelBusy, setChannelBusy] = useState(false)
  const [channelEditName, setChannelEditName] = useState('')
  const [channelEditUsername, setChannelEditUsername] = useState('')
  const [channelEditDescription, setChannelEditDescription] = useState('')
  const [channelEditPublic, setChannelEditPublic] = useState(true)
  const [channelEditAvatarFile, setChannelEditAvatarFile] = useState<File | null>(null)

  const [tab, setTab] = useState<Tab>('chats')
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('main')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [profileToShow, setProfileToShow] = useState<Profile | null>(null)
  const [showLatestButton, setShowLatestButton] = useState(false)
  const [newMessagesCount, setNewMessagesCount] = useState(0)
  const [privacy, setPrivacy] = useState<PrivacyPreferences>(defaultPrivacy)
  const [privacyReady, setPrivacyReady] = useState(false)
  const [compactMode, setCompactMode] = useState(false)
  const [animations, setAnimations] = useState(true)
  const [messageNotifications, setMessageNotifications] = useState(true)
  const [callNotifications, setCallNotifications] = useState(true)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [language, setLanguage] = useState('ru')
  const [themeName, setThemeName] = useState<ThemeName>('ultraviolet')
  const [messageFontSize, setMessageFontSize] = useState(14)
  const [messageRadius, setMessageRadius] = useState(18)

  const messagesContainerRef = useRef<HTMLElement | null>(null)
  const chatsRef = useRef<Chat[]>([])
  const activeChatIdRef = useRef<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const nearBottomRef = useRef(true)
  const voiceCalls = useVoiceCalls(userId)

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop()
      }
      recordingStreamRef.current?.getTracks().forEach(track => track.stop())
    }
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return

    const updateViewport = () => {
      document.documentElement.style.setProperty('--visual-viewport-height', `${viewport.height}px`)
      document.documentElement.style.setProperty('--visual-viewport-offset-top', `${viewport.offsetTop}px`)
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

  useEffect(() => {
    chatsRef.current = chats
  }, [chats])

  useEffect(() => {
    activeChatIdRef.current = activeChat?.id ?? null
  }, [activeChat?.id])

  useEffect(() => {
    setSelectedFiles([])
  }, [activeChat?.id])

  const showNotice = (text: string) => {
    setNotice(text)
    window.setTimeout(() => setNotice(''), 4000)
  }

  const navigateTab = (nextTab: Tab) => {
    setTab(nextTab)
    setActiveChat(null)
    setActiveChannel(null)
    setSearch('')
    setUsers([])
    setProfileOpen(false)
    setChatActionsOpen(false)
    setShowCreateChannel(false)
    setShowChannelManagement(false)
    if (nextTab === 'settings') setSettingsSection('main')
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
    const { data: stateRows, error: stateError } = await supabase
      .from('void_chat_user_state')
      .select('user_id, conversation_id, cleared_at, is_hidden, is_blocked')
      .eq('user_id', id)

    if (stateError) {
      showNotice('Не удалось загрузить настройки диалогов: ' + stateError.message)
      return
    }

    const stateMap = Object.fromEntries(
      ((stateRows ?? []) as ChatUserState[]).map(item => [item.conversation_id, item])
    ) as Record<string, ChatUserState>
    setChatStates(stateMap)
    const visibleRows = rows.filter(row => !stateMap[row.id]?.is_hidden)

    const otherIds = [...new Set(
      visibleRows.flatMap(row =>
        (row.conversation_members ?? [])
          .map((member: { user_id: string }) => member.user_id)
          .filter((memberId: string) => memberId !== id)
      )
    )] as string[]

    let profiles: Profile[] = []
    if (otherIds.length) {
      const result = await supabase
        .from('profiles')
        .select('id, username, first_name, last_name, avatar_url, about, profile_emoji, profile_theme, profile_background_url, profile_accent')
        .in('id', otherIds)
      profiles = (result.data ?? []) as Profile[]
    }

    const conversationIds = visibleRows.map(row => row.id)
    let latestByConversation = new Map<string, { content: string; created_at: string; message_type: string }>()
    if (conversationIds.length) {
      const latestResult = await supabase
        .from('messages')
        .select('conversation_id, content, created_at, message_type')
        .in('conversation_id', conversationIds)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })

      for (const item of latestResult.data ?? []) {
        if (!latestByConversation.has(item.conversation_id)) {
          latestByConversation.set(item.conversation_id, {
            content: item.content,
            created_at: item.created_at,
            message_type: item.message_type,
          })
        }
      }
    }

    const mapped: Chat[] = visibleRows.map(row => {
      const members = (row.conversation_members ?? [])
        .map((member: { user_id: string }) => member.user_id)
      const latestCandidate = latestByConversation.get(row.id)
      const state = stateMap[row.id]
      const latest = latestCandidate && (!state?.cleared_at || latestCandidate.created_at > state.cleared_at)
        ? latestCandidate
        : undefined
      const preview = latest
        ? latest.message_type === 'text'
          ? latest.content
          : latest.message_type === 'image'
            ? 'Фото'
            : latest.message_type === 'video'
              ? 'Видео'
              : latest.message_type === 'audio'
                ? 'Голосовое сообщение'
                : 'Вложение'
        : ''
      return {
        id: row.id,
        type: row.type,
        title: row.title,
        updated_at: latest?.created_at ?? row.updated_at,
        lastMessageAt: latest?.created_at,
        lastMessage: preview,
        members,
        otherUser: profiles.find(profile => members.includes(profile.id)),
      }
    }).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    setChats(mapped)
  }, [])

  const loadMessages = useCallback(async (chatId: string) => {
    const { data: chatState } = await supabase
      .from('void_chat_user_state')
      .select('cleared_at')
      .eq('user_id', userId)
      .eq('conversation_id', chatId)
      .maybeSingle()

    let query = supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', chatId)
      .is('deleted_at', null)

    if (chatState?.cleared_at) {
      query = query.gt('created_at', chatState.cleared_at)
    }

    const { data, error } = await query.order('created_at', { ascending: true })

    if (error) {
      showNotice('Не удалось загрузить сообщения: ' + error.message)
      return
    }
    nearBottomRef.current = true
    setNewMessagesCount(0)
    setShowLatestButton(false)
    setMessages((data ?? []) as Message[])
  }, [userId])

  // Resolve short-lived signed URLs for private message attachments.
  useEffect(() => {
    let cancelled = false

    async function resolveMediaUrls() {
      const mediaMessages = messages.filter(item =>
        ['image', 'video', 'audio', 'file'].includes(item.message_type)
      )

      const resolved = await Promise.all(mediaMessages.map(async item => {
        const payload = parseMessageMedia(item.content)
        if (!payload) return [item.id, ''] as const

        const { data, error } = await supabase.storage
          .from(MESSAGE_MEDIA_BUCKET)
          .createSignedUrl(payload.storage_path, 10 * 60)

        if (error) {
          console.warn('Could not create media URL:', error.message)
          return [item.id, '__unavailable__'] as const
        }

        return [item.id, data.signedUrl] as const
      }))

      if (!cancelled) {
        setMediaUrls(Object.fromEntries(resolved))
      }
    }

    const refreshMediaUrls = () => {
      if (document.visibilityState === 'visible') void resolveMediaUrls()
    }

    void resolveMediaUrls()
    const refreshTimer = window.setInterval(refreshMediaUrls, 8 * 60 * 1000)
    document.addEventListener('visibilitychange', refreshMediaUrls)

    return () => {
      cancelled = true
      window.clearInterval(refreshTimer)
      document.removeEventListener('visibilitychange', refreshMediaUrls)
    }
  }, [messages])

  const loadChannels = useCallback(async (id: string) => {
    const [channelResult, memberResult] = await Promise.all([
      supabase
        .from('void_channels')
        .select('id, owner_id, name, username, description, avatar_url, is_public, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('void_channel_members')
        .select('channel_id, role')
        .eq('user_id', id),
    ])

    if (channelResult.error) {
      showNotice('Не удалось загрузить каналы: ' + channelResult.error.message)
      return
    }
    if (memberResult.error) {
      showNotice('Не удалось загрузить подписки: ' + memberResult.error.message)
      return
    }

    const roles = new Map<string, ChannelRole>(
      (memberResult.data ?? []).map(item => [item.channel_id, item.role as ChannelRole] as const)
    )

    const mapped = await Promise.all((channelResult.data ?? []).map(async item => {
      const { data: count, error: countError } = await supabase.rpc(
        'get_void_channel_subscriber_count',
        { p_channel_id: item.id }
      )

      if (countError) {
        console.warn('Channel subscriber count unavailable:', countError.message)
      }

      return {
        ...item,
        subscriber_count: Number(count ?? 0),
        role: item.owner_id === id ? 'owner' as ChannelRole : roles.get(item.id) ?? null,
      }
    })) as VoidChannel[]

    setChannels(mapped)
  }, [])

  const loadChannelPosts = useCallback(async (channelId: string) => {
    const { data, error } = await supabase
      .from('void_channel_posts')
      .select('id, channel_id, author_id, content, created_at, edited_at')
      .eq('channel_id', channelId)
      .order('created_at', { ascending: true })

    if (error) {
      showNotice('Не удалось загрузить публикации: ' + error.message)
      return
    }

    setChannelPosts((data ?? []) as VoidChannelPost[])
  }, [])

  async function loadChannelMembers(channelId: string) {
    const { data, error } = await supabase
      .from('void_channel_members')
      .select('channel_id, user_id, role')
      .eq('channel_id', channelId)
      .order('joined_at', { ascending: true })

    if (error) {
      showNotice('Не удалось загрузить участников: ' + error.message)
      return
    }

    const memberRows = data ?? []
    const ids = memberRows.map(item => item.user_id)
    let profiles: Profile[] = []

    if (ids.length) {
      const result = await supabase
        .from('profiles')
        .select('id, username, first_name, last_name, avatar_url, about, profile_emoji, profile_theme, profile_background_url, profile_accent')
        .in('id', ids)
      profiles = (result.data ?? []) as Profile[]
    }

    setChannelMembers(memberRows.map(item => {
      const profile = profiles.find(person => person.id === item.user_id)
      return {
        channel_id: item.channel_id,
        user_id: item.user_id,
        role: item.role as ChannelRole,
        username: profile?.username ?? 'VOID user',
        avatar_url: profile?.avatar_url ?? null,
      }
    }))
  }

  // Restore authentication session.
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
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return
      setUserId(session?.user.id ?? '')
      setAuthenticated(Boolean(session))
      setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  // Load conversations when the user signs in.
  useEffect(() => {
    if (authenticated && userId) {
      void loadChats(userId)
      void loadChannels(userId)
    }
  }, [authenticated, userId, loadChats, loadChannels])

  // Keep the channel directory and the user's subscriptions in sync without reloads.
  useEffect(() => {
    if (!authenticated || !userId) return

    const channelsRealtime = supabase
      .channel('void-channel-directory-' + userId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'void_channels' },
        () => { void loadChannels(userId) }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'void_channel_members',
          filter: 'user_id=eq.' + userId,
        },
        () => { void loadChannels(userId) }
      )
      .subscribe()

    return () => { void supabase.removeChannel(channelsRealtime) }
  }, [authenticated, userId, loadChannels])

  // Load own profile.
  useEffect(() => {
    if (!authenticated || !userId) return
    let cancelled = false

    async function loadProfile() {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, username, first_name, last_name, avatar_url, about, profile_emoji, profile_theme, profile_background_url, profile_accent')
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
    return () => { cancelled = true }
  }, [authenticated, userId])

  // Load local privacy preferences for this account on this browser.
  useEffect(() => {
    if (!userId) return
    setPrivacyReady(false)
    try {
      const saved = localStorage.getItem(`void-privacy-${userId}`)
      setPrivacy(saved ? { ...defaultPrivacy, ...JSON.parse(saved) } : defaultPrivacy)
    } catch {
      setPrivacy(defaultPrivacy)
    }
    setPrivacyReady(true)
  }, [userId])

  useEffect(() => {
    if (!userId || !privacyReady) return
    localStorage.setItem(`void-privacy-${userId}`, JSON.stringify(privacy))
  }, [userId, privacy, privacyReady])

  // Persist appearance preferences per account on this browser.
  useEffect(() => {
    if (!userId) return
    try {
      const saved = localStorage.getItem(`void-appearance-${userId}`)
      if (!saved) return
      const parsed = JSON.parse(saved) as { themeName?: ThemeName; messageFontSize?: number; messageRadius?: number }
      if (parsed.themeName && parsed.themeName in themePresets) setThemeName(parsed.themeName)
      if (typeof parsed.messageFontSize === 'number') setMessageFontSize(Math.min(18, Math.max(12, parsed.messageFontSize)))
      if (typeof parsed.messageRadius === 'number') setMessageRadius(Math.min(28, Math.max(8, parsed.messageRadius)))
    } catch (error) {
      console.warn('Appearance settings could not be restored:', error)
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    localStorage.setItem(`void-appearance-${userId}`, JSON.stringify({ themeName, messageFontSize, messageRadius }))
  }, [userId, themeName, messageFontSize, messageRadius])

  // Presence: online state and live typing indicator. No phone number or email is exposed.
  useEffect(() => {
    if (!authenticated || !userId) return

    const presenceChannel = supabase.channel('void-presence', {
      config: { presence: { key: userId } },
    })

    const refreshPresence = () => {
      const state = presenceChannel.presenceState() as Record<string, PresencePayload[]>
      const next: Record<string, PresencePayload> = {}
      Object.values(state).flat().forEach(entry => {
        if (entry?.user_id) next[entry.user_id] = entry
      })
      setPresenceByUser(next)
    }

    presenceChannel
      .on('presence', { event: 'sync' }, refreshPresence)
      .on('presence', { event: 'join' }, refreshPresence)
      .on('presence', { event: 'leave' }, refreshPresence)
      .subscribe(async (status: string) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            user_id: userId,
            username: myProfile?.username ?? '',
            show_online: privacy.showOnline,
          })
        }
      })

    presenceChannelRef.current = presenceChannel

    return () => {
      if (typingTimeoutRef.current !== null) {
        window.clearTimeout(typingTimeoutRef.current)
        typingTimeoutRef.current = null
      }
      void presenceChannel.untrack()
      void supabase.removeChannel(presenceChannel)
      presenceChannelRef.current = null
      setPresenceByUser(previous => {
        const next = { ...previous }
        delete next[userId]
        return next
      })
    }
  }, [authenticated, userId])

  useEffect(() => {
    const presenceChannel = presenceChannelRef.current
    if (!presenceChannel || !userId) return
    void presenceChannel.track({
      user_id: userId,
      username: myProfile?.username ?? '',
      show_online: privacy.showOnline,
    })
  }, [userId, myProfile?.username, privacy.showOnline])

  // Typing is a short-lived broadcast, not repeated Presence.track() calls.
  useEffect(() => {
    if (!activeChat || !userId) {
      setPeerTyping(false)
      return
    }

    const typingChannel = supabase
      .channel('void-typing-' + activeChat.id, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }: { payload: { sender_id?: string; is_typing?: boolean } }) => {
        if (payload?.sender_id === userId) return
        setPeerTyping(Boolean(payload?.is_typing))
        if (peerTypingTimeoutRef.current !== null) window.clearTimeout(peerTypingTimeoutRef.current)
        if (payload?.is_typing) {
          peerTypingTimeoutRef.current = window.setTimeout(() => setPeerTyping(false), 2200)
        }
      })
      .subscribe()

    typingChannelRef.current = typingChannel

    return () => {
      if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current)
      if (peerTypingTimeoutRef.current !== null) window.clearTimeout(peerTypingTimeoutRef.current)
      void typingChannel.send({
        type: 'broadcast',
        event: 'typing',
        payload: { sender_id: userId, is_typing: false },
      })
      void supabase.removeChannel(typingChannel)
      typingChannelRef.current = null
      setPeerTyping(false)
    }
  }, [activeChat?.id, userId])

  // Read receipts: update this user's read cursor and subscribe to the peer's cursor.
  useEffect(() => {
    if (!activeChat || !userId) {
      setPeerLastReadAt(null)
      return
    }

    let cancelled = false
    const refreshPeerRead = async () => {
      const { data, error } = await supabase
        .from('void_chat_reads')
        .select('user_id, last_read_at')
        .eq('conversation_id', activeChat.id)
        .neq('user_id', userId)
        .order('last_read_at', { ascending: false })
        .limit(1)

      if (cancelled) return
      if (error) {
        console.warn('Read receipts unavailable. Apply the latest SQL migration.', error.message)
        return
      }
      setPeerLastReadAt(data?.[0]?.last_read_at ?? null)
    }

    void refreshPeerRead()
    const readChannel = supabase
      .channel('void-chat-reads-' + activeChat.id)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'void_chat_reads', filter: 'conversation_id=eq.' + activeChat.id },
        () => { void refreshPeerRead() }
      )
      .subscribe()

    return () => {
      cancelled = true
      void supabase.removeChannel(readChannel)
    }
  }, [activeChat?.id, userId])

  useEffect(() => {
    if (!activeChat || !userId || !privacy.readReceipts || messages.length === 0) return
    const latest = messages[messages.length - 1]
    void supabase
      .from('void_chat_reads')
      .upsert({
        user_id: userId,
        conversation_id: activeChat.id,
        last_read_at: latest.created_at,
      }, { onConflict: 'user_id,conversation_id' })
      .then(({ error }: { error: { message: string } | null }) => {
        if (error) console.warn('Could not update read receipt:', error.message)
      })
  }, [activeChat?.id, messages, privacy.readReceipts, userId])

  // Subscribe to new messages across all conversations and keep the inbox sorted.
  useEffect(() => {
    if (!authenticated || !userId) return

    const inboxChannel = supabase
      .channel('void-inbox-' + userId)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        payload => {
          const incoming = payload.new as Message
          const conversationKnown = chatsRef.current.some(
            chat => chat.id === incoming.conversation_id
          )

          setChats(previous => previous
            .map(chat => chat.id === incoming.conversation_id
              ? {
                  ...chat,
                  updated_at: incoming.created_at,
                  lastMessageAt: incoming.created_at,
                  lastMessage: incoming.message_type === 'text'
                    ? incoming.content
                    : incoming.message_type === 'image'
                      ? 'Фото'
                      : incoming.message_type === 'video'
                        ? 'Видео'
                        : incoming.message_type === 'audio'
                          ? 'Голосовое сообщение'
                          : 'Вложение',
                }
              : chat
            )
            .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
          )

          if (!conversationKnown) void loadChats(userId)
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversation_members',
          filter: 'user_id=eq.' + userId,
        },
        () => { void loadChats(userId) }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'void_chat_user_state',
          filter: 'user_id=eq.' + userId,
        },
        payload => {
          const state = (payload.new ?? payload.old) as ChatUserState | undefined
          if (!state?.conversation_id) return
          void loadChats(userId)

          if (activeChatIdRef.current === state.conversation_id) {
            if (state.is_hidden) {
              setActiveChat(null)
            } else {
              void loadMessages(state.conversation_id)
            }
          }
        }
      )
      .subscribe()

    return () => { void supabase.removeChannel(inboxChannel) }
  }, [authenticated, userId, loadChats, loadMessages])

  // Subscribe to the currently opened conversation.
  useEffect(() => {
    if (!activeChat) {
      setMessages([])
      return
    }

    nearBottomRef.current = true
    setNewMessagesCount(0)
    setShowLatestButton(false)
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
          setMessages(previous => previous.some(item => item.id === incoming.id)
            ? previous
            : [...previous, incoming]
          )

          if (!nearBottomRef.current && incoming.sender_id !== userId) {
            setNewMessagesCount(count => count + 1)
            setShowLatestButton(true)
          }
        }
      )
      .subscribe()

    return () => { void supabase.removeChannel(channel) }
  }, [activeChat?.id, loadMessages, userId])

  // Realtime channel publications.
  useEffect(() => {
    if (!activeChannel) {
      setChannelPosts([])
      setChannelMembers([])
      return
    }

    void loadChannelPosts(activeChannel.id)
    if (activeChannel.role === 'owner' || activeChannel.role === 'admin') {
      void loadChannelMembers(activeChannel.id)
    }

    const channel = supabase
      .channel('void-channel-posts-' + activeChannel.id)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'void_channel_posts',
          filter: 'channel_id=eq.' + activeChannel.id,
        },
        () => { void loadChannelPosts(activeChannel.id) }
      )
      .subscribe()

    return () => { void supabase.removeChannel(channel) }
  }, [activeChannel?.id, activeChannel?.role, loadChannelPosts])

  // Keep the bottom in view only when the user is already near the latest messages.
  useEffect(() => {
    if (!nearBottomRef.current) return
    window.requestAnimationFrame(() => {
      const container = messagesContainerRef.current
      if (container) container.scrollTop = container.scrollHeight
    })
  }, [messages])

  function handleMessagesScroll() {
    const container = messagesContainerRef.current
    if (!container) return
    const distance = container.scrollHeight - container.scrollTop - container.clientHeight
    const nearBottom = distance < 110
    nearBottomRef.current = nearBottom
    if (nearBottom) {
      setShowLatestButton(false)
      setNewMessagesCount(0)
    } else {
      setShowLatestButton(true)
    }
  }

  function scrollToLatest() {
    const container = messagesContainerRef.current
    if (container) container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
    nearBottomRef.current = true
    setNewMessagesCount(0)
    setShowLatestButton(false)
  }

  async function searchUsers(value: string) {
    setSearch(value)
    const username = value.trim().replace(/^@/, '').toLowerCase()
    if (username.length < 2) {
      setUsers([])
      return
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, first_name, last_name, avatar_url, about, profile_emoji, profile_theme, profile_background_url, profile_accent')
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
        setActiveChannel(null)
        setChatActionsOpen(false)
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
        lastMessage: 'Начать переписку',
        members: [userId, profile.id],
        otherUser: profile,
      }

      if (chatStates[conversationId]?.is_hidden) {
        await saveChatState(conversationId, { is_hidden: false })
      }
      setChats(previous => [newChat, ...previous.filter(chat => chat.id !== conversationId)])
      setActiveChat(newChat)
      setActiveChannel(null)
      setChatActionsOpen(false)
      setTab('chats')
      setSearch('')
      setUsers([])
    } catch (error) {
      console.error('Ошибка создания диалога:', error)
      showNotice(error instanceof Error ? error.message : 'Не удалось создать диалог')
    } finally {
      setBusy(false)
    }
  }

  function sendTypingBroadcast(isTyping: boolean) {
    const channel = typingChannelRef.current
    if (!channel) return
    void channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: { sender_id: userId, is_typing: isTyping },
    })
  }

  function updateMessageDraft(value: string) {
    setMessage(value)
    if (!typingChannelRef.current) return

    if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current)

    if (value.trim()) {
      const now = Date.now()
      // Throttle broadcasts so every keystroke does not flood Realtime.
      if (now - lastTypingBroadcastRef.current > 900) {
        sendTypingBroadcast(true)
        lastTypingBroadcastRef.current = now
      }
      typingTimeoutRef.current = window.setTimeout(() => {
        sendTypingBroadcast(false)
      }, 1700)
    } else {
      sendTypingBroadcast(false)
    }
  }

  async function uploadMediaMessage(file: File, forcedType?: 'audio', caption = '') {
    if (!activeChat) throw new Error('Сначала открой диалог')
    if (file.size > MAX_MESSAGE_MEDIA_BYTES) {
      throw new Error('Файл больше 100 МБ. Выбери файл меньшего размера.')
    }

    const messageType = forcedType ?? getMessageMediaType(file)
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'attachment'
    const uniqueId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const storagePath = `${activeChat.id}/${userId}/${uniqueId}-${safeName}`
    const bucket = supabase.storage.from(MESSAGE_MEDIA_BUCKET)

    const { error: uploadError } = await bucket.upload(storagePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'application/octet-stream',
    })

    if (uploadError) throw uploadError

    const payload: MessageMediaPayload = {
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      size: file.size,
      caption,
    }

    const { error: messageError } = await supabase
      .from('messages')
      .insert({
        conversation_id: activeChat.id,
        sender_id: userId,
        content: JSON.stringify(payload),
        message_type: messageType,
      })

    if (messageError) {
      await bucket.remove([storagePath])
      throw messageError
    }
  }

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault()

    const content = message.trim()
    const filesToSend = [...selectedFiles]

    if ((!content && filesToSend.length === 0) || !activeChat || busy) return
    if (chatStates[activeChat.id]?.is_blocked) {
      showNotice('Этот диалог заблокирован. Сначала разблокируй пользователя.')
      return
    }

    setBusy(true)
    nearBottomRef.current = true
    const successfullySentFiles: File[] = []

    try {
      if (filesToSend.length > 0) {
        for (const [index, file] of filesToSend.entries()) {
          await uploadMediaMessage(file, undefined, index === 0 ? content : '')
          successfullySentFiles.push(file)
        }
      } else if (content) {
        const { error } = await supabase
          .from('messages')
          .insert({
            conversation_id: activeChat.id,
            sender_id: userId,
            content,
            message_type: 'text',
          })

        if (error) throw error
      }

      setMessage('')
      setSelectedFiles([])
      if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current)
      sendTypingBroadcast(false)
    } catch (error) {
      if (successfullySentFiles.length > 0) {
        setSelectedFiles(previous => previous.filter(file => !successfullySentFiles.includes(file)))
      }
      console.error('Message send failed:', error)
      showNotice(error instanceof Error ? error.message : 'Не удалось отправить сообщение')
    } finally {
      setBusy(false)
    }
  }

  async function toggleVoiceRecording() {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop()
      return
    }

    if (!activeChat || chatStates[activeChat.id]?.is_blocked) {
      showNotice('Сначала открой незаблокированный чат')
      return
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showNotice('Запись голосовых не поддерживается этим браузером')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      recordingStreamRef.current = stream
      voiceChunksRef.current = []

      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find(type => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime } : undefined)

      recorder.ondataavailable = event => {
        if (event.data.size > 0) voiceChunksRef.current.push(event.data)
      }

      recorder.onerror = () => {
        stream.getTracks().forEach(track => track.stop())
        recordingStreamRef.current = null
        setRecordingVoice(false)
        showNotice('Не удалось записать голосовое сообщение')
      }

      recorder.onstop = () => {
        const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        stream.getTracks().forEach(track => track.stop())
        recordingStreamRef.current = null
        mediaRecorderRef.current = null
        setRecordingVoice(false)

        if (blob.size > 0) {
          const voiceExtension = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm'
          const voiceFile = new File([blob], `voice-${Date.now()}.${voiceExtension}`, {
            type: blob.type || 'audio/webm',
          })
          setBusy(true)
          void uploadMediaMessage(voiceFile, 'audio')
            .then(() => showNotice('Голосовое сообщение отправлено'))
            .catch(error => showNotice(error instanceof Error ? error.message : 'Не удалось отправить голосовое'))
            .finally(() => setBusy(false))
        }
      }

      mediaRecorderRef.current = recorder
      recorder.start(250)
      setRecordingVoice(true)
    } catch (error) {
      console.error('Voice recording failed:', error)
      showNotice('Нет доступа к микрофону или запись недоступна')
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      showNotice('Скопировано')
    } catch {
      showNotice('Не удалось скопировать')
    }
  }

  async function saveChatState(conversationId: string, patch: Partial<ChatUserState>) {
    const existing = chatStates[conversationId]
    const values = {
      user_id: userId,
      conversation_id: conversationId,
      cleared_at: existing?.cleared_at ?? null,
      is_hidden: existing?.is_hidden ?? false,
      is_blocked: existing?.is_blocked ?? false,
      ...patch,
      updated_at: new Date().toISOString(),
    }

    const { data, error } = await supabase
      .from('void_chat_user_state')
      .upsert(values, { onConflict: 'user_id,conversation_id' })
      .select('user_id, conversation_id, cleared_at, is_hidden, is_blocked')
      .single()

    if (error) {
      showNotice('Не удалось сохранить действие: ' + error.message)
      return false
    }

    setChatStates(previous => ({ ...previous, [conversationId]: data as ChatUserState }))
    return true
  }

  async function removeDeletedMediaObjects(paths: unknown): Promise<boolean> {
    const safePaths = Array.isArray(paths)
      ? paths.filter((path): path is string => typeof path === 'string' && path.length > 0)
      : []

    if (safePaths.length === 0) return false

    const { error } = await supabase.storage.from(MESSAGE_MEDIA_BUCKET).remove(safePaths)
    if (error) {
      console.warn('Media cleanup failed; access is still blocked by storage policy:', error.message)
      return true
    }

    return false
  }

  async function clearChatHistory() {
    if (!activeChat) return
    let mediaCleanupFailed = false

    if (activeChat.type === 'direct') {
      const confirmed = window.confirm(
        'Очистить историю у обоих участников? Все сообщения исчезнут из переписки у тебя и собеседника. Доступ к вложениям по новым ссылкам будет закрыт.'
      )
      if (!confirmed) return

      const { data: mediaPaths, error } = await supabase.rpc('void_clear_conversation_for_everyone', {
        p_conversation_id: activeChat.id,
      })

      if (error) {
        showNotice('Не удалось очистить историю у обоих: ' + error.message)
        return
      }

      mediaCleanupFailed = await removeDeletedMediaObjects(mediaPaths)
    } else {
      const confirmed = window.confirm('Очистить историю группы только у тебя?')
      if (!confirmed) return
      const success = await saveChatState(activeChat.id, { cleared_at: new Date().toISOString() })
      if (!success) return
    }

    setMessages([])
    setChats(previous => previous.map(chat => chat.id === activeChat.id
      ? { ...chat, lastMessage: '' }
      : chat
    ))
    setNewMessagesCount(0)
    setShowLatestButton(false)
    setChatActionsOpen(false)
    showNotice(mediaCleanupFailed
      ? 'История очищена у обоих. Часть файлов осталась в хранилище, но доступ к ним закрыт.'
      : activeChat.type === 'direct'
        ? 'История очищена у обоих участников'
        : 'История очищена на этом аккаунте')
  }

  async function deleteChatForMe() {
    if (!activeChat) return
    let mediaCleanupFailed = false

    if (activeChat.type === 'direct') {
      const confirmed = window.confirm(
        'Удалить чат у обоих участников? История будет очищена, а диалог исчезнет из списков обоих пользователей. При новом сообщении чат можно будет открыть снова.'
      )
      if (!confirmed) return

      const { data: mediaPaths, error } = await supabase.rpc('void_delete_conversation_for_everyone', {
        p_conversation_id: activeChat.id,
      })

      if (error) {
        showNotice('Не удалось удалить чат у обоих: ' + error.message)
        return
      }

      mediaCleanupFailed = await removeDeletedMediaObjects(mediaPaths)
    } else {
      const confirmed = window.confirm('Удалить группу только из своего списка? Для остальных участников она останется.')
      if (!confirmed) return
      const success = await saveChatState(activeChat.id, { is_hidden: true })
      if (!success) return
    }

    setChats(previous => previous.filter(chat => chat.id !== activeChat.id))
    setMessages([])
    setActiveChat(null)
    setChatActionsOpen(false)
    showNotice(mediaCleanupFailed
      ? 'Чат удалён у обоих. Часть файлов осталась в хранилище, но доступ к ним закрыт.'
      : activeChat.type === 'direct'
        ? 'Чат удалён у обоих участников'
        : 'Группа удалена из твоего списка')
  }

  async function toggleBlockChat() {
    if (!activeChat || activeChat.type !== 'direct') return
    const blocked = Boolean(chatStates[activeChat.id]?.is_blocked)
    const success = await saveChatState(activeChat.id, { is_blocked: !blocked })
    if (!success) return
    setChatActionsOpen(false)
    showNotice(blocked ? 'Блокировка снята' : 'Диалог заблокирован')
  }

  function toggleChannelManagement() {
    if (!showChannelManagement && activeChannel) {
      setChannelEditName(activeChannel.name)
      setChannelEditUsername(activeChannel.username ?? '')
      setChannelEditDescription(activeChannel.description ?? '')
      setChannelEditPublic(activeChannel.is_public)
      setChannelEditAvatarFile(null)
      void loadChannelMembers(activeChannel.id)
    }
    setShowChannelManagement(value => !value)
  }

  async function saveChannelSettings(event: React.FormEvent) {
    event.preventDefault()
    if (!activeChannel || activeChannel.role !== 'owner' || channelBusy) return

    const username = channelEditUsername.trim().replace(/^@/, '').toLowerCase()
    if (username && !/^[a-z0-9_]{4,32}$/.test(username)) {
      showNotice('Username канала: 4–32 символа, латиница, цифры и _')
      return
    }

    setChannelBusy(true)
    try {
      let avatarUrl = activeChannel.avatar_url
      if (channelEditAvatarFile) {
        if (!channelEditAvatarFile.type.startsWith('image/')) {
          throw new Error('Для аватара нужен файл изображения')
        }
        if (channelEditAvatarFile.size > 5 * 1024 * 1024) {
          throw new Error('Размер аватара не должен превышать 5 МБ')
        }
        const extension = channelEditAvatarFile.name.split('.').pop()?.toLowerCase() || 'jpg'
        const path = `${activeChannel.id}/avatar-${Date.now()}.${extension}`
        const upload = await supabase.storage
          .from('void-channel-avatars')
          .upload(path, channelEditAvatarFile, { upsert: true, contentType: channelEditAvatarFile.type })
        if (upload.error) throw upload.error
        avatarUrl = supabase.storage.from('void-channel-avatars').getPublicUrl(path).data.publicUrl
      }

      const { error } = await supabase
        .from('void_channels')
        .update({
          name: channelEditName.trim(),
          username: username || null,
          description: channelEditDescription.trim(),
          is_public: channelEditPublic,
          avatar_url: avatarUrl,
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeChannel.id)

      if (error) throw error

      const updated = {
        ...activeChannel,
        name: channelEditName.trim(),
        username: username || null,
        description: channelEditDescription.trim(),
        is_public: channelEditPublic,
        avatar_url: avatarUrl,
      }
      setActiveChannel(updated)
      setChannels(previous => previous.map(item => item.id === updated.id ? updated : item))
      setChannelEditAvatarFile(null)
      showNotice('Настройки канала сохранены')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Не удалось сохранить настройки канала')
    } finally {
      setChannelBusy(false)
    }
  }

  function selectChannel(channel: VoidChannel) {
    setActiveChat(null)
    setActiveChannel(channel)
    setShowCreateChannel(false)
    setShowChannelManagement(false)
    setTab('channels')
  }

  async function createChannel(event: React.FormEvent) {
    event.preventDefault()
    if (!channelName.trim() || channelBusy) return

    const username = channelUsername.trim().replace(/^@/, '').toLowerCase()
    if (username && !/^[a-z0-9_]{4,32}$/.test(username)) {
      showNotice('Ссылка канала: 4–32 символа, латиница, цифры и _')
      return
    }

    setChannelBusy(true)
    try {
      const { data, error } = await supabase
        .from('void_channels')
        .insert({
          owner_id: userId,
          name: channelName.trim(),
          username: username || null,
          description: channelDescription.trim(),
          is_public: channelIsPublic,
        })
        .select('id, owner_id, name, username, description, avatar_url, is_public, created_at')
        .single()

      if (error) throw error

      let avatarUrl: string | null = null
      let avatarWarning = ''
      if (channelAvatarFile) {
        const extension = channelAvatarFile.name.split('.').pop()?.toLowerCase() || 'jpg'
        const path = `${data.id}/avatar-${Date.now()}.${extension}`
        const upload = await supabase.storage
          .from('void-channel-avatars')
          .upload(path, channelAvatarFile, { upsert: true, contentType: channelAvatarFile.type })

        if (upload.error) {
          avatarWarning = 'Канал создан, но аватар не загрузился: ' + upload.error.message
        } else {
          avatarUrl = supabase.storage.from('void-channel-avatars').getPublicUrl(path).data.publicUrl
          const update = await supabase
            .from('void_channels')
            .update({ avatar_url: avatarUrl })
            .eq('id', data.id)
          if (update.error) avatarWarning = 'Канал создан, но аватар не обновился: ' + update.error.message
        }
      }

      const created: VoidChannel = { ...data, avatar_url: avatarUrl, role: 'owner', subscriber_count: 1 }
      setChannels(previous => [created, ...previous.filter(item => item.id !== created.id)])
      setActiveChannel(created)
      setChannelName('')
      setChannelUsername('')
      setChannelDescription('')
      setChannelAvatarFile(null)
      setChannelIsPublic(true)
      setShowCreateChannel(false)
      showNotice(avatarWarning || 'Канал создан')
    } catch (error) {
      console.error('Create channel error:', error)
      showNotice(error instanceof Error ? error.message : 'Не удалось создать канал')
    } finally {
      setChannelBusy(false)
    }
  }

  async function joinChannel(channel: VoidChannel) {
    const { error } = await supabase
      .from('void_channel_members')
      .insert({ channel_id: channel.id, user_id: userId, role: 'subscriber' })

    if (error && !error.message.toLowerCase().includes('duplicate')) {
      showNotice('Не удалось подписаться: ' + error.message)
      return
    }

    const joined = { ...channel, role: 'subscriber' as ChannelRole }
    setChannels(previous => previous.map(item => item.id === channel.id ? { ...joined, subscriber_count: (item.subscriber_count ?? 0) + 1 } : item))
    setActiveChannel({ ...joined, subscriber_count: (channel.subscriber_count ?? 0) + 1 })
    void loadChannels(userId)
    showNotice('Ты подписался на канал')
  }

  async function sendChannelPost(event: React.FormEvent) {
    event.preventDefault()
    if (!activeChannel || !channelPostText.trim() || channelBusy) return
    if (activeChannel.role !== 'owner' && activeChannel.role !== 'admin') {
      showNotice('Публиковать могут только администраторы канала')
      return
    }

    setChannelBusy(true)
    const { error } = await supabase
      .from('void_channel_posts')
      .insert({ channel_id: activeChannel.id, author_id: userId, content: channelPostText.trim() })

    if (error) showNotice('Не удалось опубликовать: ' + error.message)
    else setChannelPostText('')
    setChannelBusy(false)
  }

  async function inviteChannelMember(event: React.FormEvent) {
    event.preventDefault()
    if (!activeChannel || (activeChannel.role !== 'owner' && activeChannel.role !== 'admin') || !channelInviteUsername.trim()) return

    const username = channelInviteUsername.trim().replace(/^@/, '')
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, username')
      .ilike('username', username)
      .maybeSingle()

    if (profileError || !profile) {
      showNotice('Пользователь не найден')
      return
    }
    if (profile.id === userId) {
      showNotice('Ты уже участник этого канала')
      return
    }

    const { error } = await supabase
      .from('void_channel_members')
      .upsert({ channel_id: activeChannel.id, user_id: profile.id, role: 'subscriber' }, { onConflict: 'channel_id,user_id' })

    if (error) {
      showNotice('Не удалось добавить участника: ' + error.message)
      return
    }

    setChannelInviteUsername('')
    await loadChannelMembers(activeChannel.id)
    void loadChannels(userId)
    showNotice(`@${profile.username} добавлен в канал`)
  }

  async function addChannelAdmin(event: React.FormEvent) {
    event.preventDefault()
    if (!activeChannel || activeChannel.role !== 'owner' || !channelAdminUsername.trim()) return

    const username = channelAdminUsername.trim().replace(/^@/, '')
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, username')
      .ilike('username', username)
      .maybeSingle()

    if (profileError || !profile) {
      showNotice('Пользователь не найден')
      return
    }
    if (profile.id === userId) {
      showNotice('Ты уже владелец канала')
      return
    }

    const { error } = await supabase
      .from('void_channel_members')
      .upsert({ channel_id: activeChannel.id, user_id: profile.id, role: 'admin' }, { onConflict: 'channel_id,user_id' })

    if (error) {
      showNotice('Не удалось назначить администратора: ' + error.message)
      return
    }

    setChannelAdminUsername('')
    await loadChannelMembers(activeChannel.id)
    void loadChannels(userId)
    showNotice(`@${profile.username} назначен администратором`)
  }

  async function removeChannelMember(member: VoidChannelMember) {
    if (!activeChannel || member.role === 'owner') return
    if (activeChannel.role !== 'owner' && activeChannel.role !== 'admin') return
    if (member.role === 'admin' && activeChannel.role !== 'owner') return
    if (!window.confirm(`Удалить @${member.username} из канала?`)) return

    const { error } = await supabase
      .from('void_channel_members')
      .delete()
      .eq('channel_id', activeChannel.id)
      .eq('user_id', member.user_id)

    if (error) {
      showNotice('Не удалось удалить участника: ' + error.message)
      return
    }

    await loadChannelMembers(activeChannel.id)
    void loadChannels(userId)
    showNotice('Участник удалён из канала')
  }

  async function leaveChannel() {
    if (!activeChannel || activeChannel.role === 'owner') return
    if (!window.confirm('Отписаться от этого канала?')) return

    const { error } = await supabase
      .from('void_channel_members')
      .delete()
      .eq('channel_id', activeChannel.id)
      .eq('user_id', userId)

    if (error) {
      showNotice('Не удалось отписаться: ' + error.message)
      return
    }

    setChannels(previous => previous.map(item => item.id === activeChannel.id ? { ...item, role: null, subscriber_count: Math.max(0, (item.subscriber_count ?? 1) - 1) } : item))
    setActiveChannel(null)
    setChannelPosts([])
    showNotice('Ты отписался от канала')
  }

  async function deleteChannel() {
    if (!activeChannel || activeChannel.role !== 'owner') return
    if (!window.confirm(`Удалить канал «${activeChannel.name}» вместе с публикациями и подписчиками?`)) return

    const storedFiles = await supabase.storage
      .from('void-channel-avatars')
      .list(activeChannel.id)

    if (storedFiles.data?.length) {
      await supabase.storage
        .from('void-channel-avatars')
        .remove(storedFiles.data.map(file => `${activeChannel.id}/${file.name}`))
    }

    const { error } = await supabase
      .from('void_channels')
      .delete()
      .eq('id', activeChannel.id)

    if (error) {
      showNotice('Не удалось удалить канал: ' + error.message)
      return
    }

    setChannels(previous => previous.filter(item => item.id !== activeChannel.id))
    setActiveChannel(null)
    setChannelPosts([])
    setChannelMembers([])
    setShowChannelManagement(false)
    showNotice('Канал удалён')
  }

  function openChatProfile() {
    if (!activeChat || activeChat.type !== 'direct') {
      showNotice('Профиль доступен в личном диалоге')
      return
    }
    if (!activeChat.otherUser) {
      showNotice('Профиль пользователя не найден')
      return
    }
    setProfileToShow(activeChat.otherUser)
    setProfileOpen(true)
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

  if (loading) return <div className="void-loading">VOID</div>
  if (!authenticated) return <Auth onComplete={() => setAuthenticated(true)} />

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
      data-void-theme={themeName}
      style={{
        '--void-accent': themePresets[themeName].accent,
        '--void-incoming': themePresets[themeName].incoming,
        '--void-outgoing': themePresets[themeName].outgoing,
        '--void-message-radius': `${messageRadius}px`,
        '--void-message-size': `${messageFontSize}px`,
      } as any}
      className={`telegram-app ${(activeChat || (tab === 'channels' && (activeChannel || showCreateChannel))) ? 'mobile-chat-open' : ''} ${compactMode ? 'compact-mode' : ''} ${!animations ? 'no-animations' : ''}`}
    >
      <aside className="sidebar">
        <div className="top-bar">
          <div className="void-logo">VOID</div>
          <span className="online-status">● PRIVATE</span>
        </div>

        <div className="side-tabs">
          <button className={tab === 'chats' ? 'tab-active' : ''} onClick={() => navigateTab('chats')}>Чаты</button>
          <button className={tab === 'newchat' ? 'tab-active' : ''} onClick={() => navigateTab('newchat')}>Новый чат</button>
          <button className={tab === 'channels' ? 'tab-active' : ''} onClick={() => navigateTab('channels')}>Каналы</button>
          <button className={tab === 'settings' ? 'tab-active' : ''} onClick={() => navigateTab('settings')}>Настройки</button>
        </div>

        {tab === 'chats' && (
          <input className="search" placeholder="Поиск по диалогам" value={search} onChange={event => setSearch(event.target.value)} />
        )}
        {tab === 'newchat' && (
          <input className="search" placeholder="Поиск по @username" value={search} onChange={event => void searchUsers(event.target.value)} />
        )}
        {tab === 'channels' && (
          <input className="search" placeholder="Поиск публичных каналов" value={search} onChange={event => setSearch(event.target.value)} />
        )}

        {tab === 'chats' && (
          <div className="chat-list">
            {chats.filter(chat => chatName(chat).toLowerCase().includes(search.toLowerCase())).map(chat => (
              <button className={`chat-item ${activeChat?.id === chat.id ? 'selected' : ''}`} key={chat.id} onClick={() => { setActiveChat(chat); setChatActionsOpen(false) }}>
                <div className="avatar">{chatName(chat)[0]?.toUpperCase()}</div>
                <div className="chat-info">
                  <div className="chat-title">{chatName(chat)}</div>
                  <div className="chat-preview">{chat.lastMessage || (chat.type === 'group' ? 'Группа' : 'Личный диалог')}</div>
                </div>
                {chat.type === 'direct' && chat.otherUser && presenceByUser[chat.otherUser.id]?.show_online && (
                  <span className="presence-dot" title="В сети" />
                )}
              </button>
            ))}
            {chats.length === 0 && <div className="empty-sidebar">Здесь пока нет диалогов.<br />Нажми «Новый чат», чтобы найти пользователя.</div>}
            {chats.length > 0 && !chats.some(chat => chatName(chat).toLowerCase().includes(search.toLowerCase())) && (
              <div className="empty-sidebar">Диалоги не найдены.</div>
            )}
          </div>
        )}

        {tab === 'newchat' && (
          <div className="chat-list">
            {!search.trim() && (
              <div className="empty-sidebar">
                <div className="new-chat-icon">＋</div>
                <strong>Новый диалог</strong>
                <p>Найди пользователя по имени или username. Добавлять номер телефона в VOID не нужно.</p>
              </div>
            )}
            {search.trim() && search.trim().length < 2 && <div className="empty-sidebar">Введи минимум два символа.</div>}
            {users.map(profile => (
              <button className="chat-item" key={profile.id} onClick={() => void openConversation(profile)} disabled={busy}>
                <div className="avatar">{profile.username[0]?.toUpperCase() || 'V'}</div>
                <div className="chat-info">
                  <div className="chat-title">@{profile.username}</div>
                  <div className="chat-preview">{profile.about || 'Пользователь VOID'}</div>
                </div>
              </button>
            ))}
            {search.trim().length >= 2 && users.length === 0 && <div className="empty-sidebar">Пользователи не найдены или поиск ещё выполняется.</div>}
          </div>
        )}

        {tab === 'channels' && (
          <div className="chat-list channel-sidebar-list">
            <button
              type="button"
              className="channel-create-shortcut"
              onClick={() => { setActiveChannel(null); setShowCreateChannel(true) }}
            >
              <span>＋</span> Создать канал
            </button>
            {channels
              .filter(channel =>
                `${channel.name} ${channel.username ?? ''}`.toLowerCase().includes(search.toLowerCase())
              )
              .map(channel => (
                <button
                  className={`chat-item ${activeChannel?.id === channel.id ? 'selected' : ''}`}
                  key={channel.id}
                  onClick={() => selectChannel(channel)}
                >
                  <div className="avatar channel-list-avatar">
                    {channel.avatar_url ? <img src={channel.avatar_url} alt="" /> : channel.name[0]?.toUpperCase() || 'V'}
                  </div>
                  <div className="chat-info">
                    <div className="chat-title">{channel.name}</div>
                    <div className="chat-preview">
                      {(channel.subscriber_count ?? 0).toLocaleString('ru-RU')} подписчиков · {channel.role === 'owner' ? 'Владелец' : channel.role === 'admin' ? 'Администратор' : channel.role === 'subscriber' ? 'Подписка' : 'Публичный канал'}
                    </div>
                  </div>
                </button>
              ))}
            {channels.length === 0 && (
              <div className="empty-sidebar">Пока нет каналов. Создай свой или найди публичный.</div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="settings-menu">
            <div className="settings-user-card">
              <div className="settings-avatar">
                {myProfile?.avatar_url ? <img src={myProfile.avatar_url} alt="Аватар" /> : myProfile?.username?.[0]?.toUpperCase() || 'V'}
              </div>
              <div className="settings-user-name">{myProfile?.username ? '@' + myProfile.username : 'Аккаунт VOID'}</div>
              <div className="settings-user-id">VOID ID · {userId.slice(0, 8).toUpperCase()}</div>
            </div>

            <button className={`settings-nav-item ${settingsSection === 'main' ? 'active' : ''}`} onClick={() => setSettingsSection('main')}>
              <span className="settings-nav-icon">⌂</span><span>Обзор настроек</span><span className="settings-chevron">›</span>
            </button>
            <div className="settings-group-label">АККАУНТ И ПРИВАТНОСТЬ</div>
            {settingsItems.slice(0, 2).map(item => (
              <button key={item.id} className={`settings-nav-item ${settingsSection === item.id ? 'active' : ''}`} onClick={() => setSettingsSection(item.id)}>
                <span className="settings-nav-icon">{item.icon}</span><span>{item.title}</span><span className="settings-chevron">›</span>
              </button>
            ))}
            <div className="settings-group-label">ПЕРСОНАЛИЗАЦИЯ</div>
            {settingsItems.slice(2, 4).map(item => (
              <button key={item.id} className={`settings-nav-item ${settingsSection === item.id ? 'active' : ''}`} onClick={() => setSettingsSection(item.id)}>
                <span className="settings-nav-icon">{item.icon}</span><span>{item.title}</span><span className="settings-chevron">›</span>
              </button>
            ))}
            <div className="settings-group-label">ДОПОЛНИТЕЛЬНО</div>
            {settingsItems.slice(4).map(item => (
              <button key={item.id} className={`settings-nav-item ${settingsSection === item.id ? 'active' : ''}`} onClick={() => setSettingsSection(item.id)}>
                <span className="settings-nav-icon">{item.icon}</span><span>{item.title}</span><span className="settings-chevron">›</span>
              </button>
            ))}
            <button className="logout-button" onClick={() => void logout()}>Выйти из аккаунта</button>
          </div>
        )}

        <div className="sidebar-bottom"><span className="void-logo">VOID</span><span>Private communication</span></div>
      </aside>

      <main className="chat-window">
        {activeChat && tab === 'chats' ? (
          <>
            <header className="chat-header">
              <button className="mobile-back-button" type="button" onClick={() => setActiveChat(null)} aria-label="Назад к чатам">‹</button>
              <button className="header-person profile-trigger" type="button" onClick={openChatProfile} title="Открыть профиль">
                <div className="avatar">{chatName(activeChat)[0]?.toUpperCase()}</div>
                <div className="header-person-text">
                  <div className="chat-title">{chatName(activeChat)}</div>
                  <div className="chat-preview">
                    {peerTyping
                      ? 'печатает…'
                      : activeChat.otherUser && presenceByUser[activeChat.otherUser.id]?.show_online
                        ? 'в сети'
                        : 'Открыть профиль'}
                  </div>
                </div>
              </button>
              <div className="header-buttons">
                <button title="Аудиозвонок" disabled={activeChat.type !== 'direct' || !privacy.allowCalls || Boolean(chatStates[activeChat.id]?.is_blocked)} onClick={() => void voiceCalls.startCall(activeChat)}>☎</button>
                <button title="Информация" onClick={openChatProfile}>ⓘ</button>
                <button title="Действия с чатом" onClick={() => setChatActionsOpen(value => !value)}>⋯</button>
              </div>
              {chatActionsOpen && (
                <div className="chat-actions-menu">
                  <button onClick={openChatProfile}>Профиль пользователя</button>
                  <button onClick={() => void clearChatHistory()}>Очистить историю{activeChat.type === 'direct' ? ' у обоих' : ' у меня'}</button>
                  {activeChat.type === 'direct' && (
                    <button onClick={() => void toggleBlockChat()}>{chatStates[activeChat.id]?.is_blocked ? 'Разблокировать пользователя' : 'Заблокировать пользователя'}</button>
                  )}
                  <button className="danger-action" onClick={() => void deleteChatForMe()}>{activeChat.type === 'direct' ? 'Удалить чат у обоих' : 'Удалить группу у меня'}</button>
                </div>
              )}
            </header>

            <section
              className="messages"
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
            >
              {messages.length === 0 && (
                <div className="void-empty-chat">
                  <div className="void-empty-sticker">👋</div>
                  <h2>Начни общение</h2>
                  <p>Это начало вашей переписки. Напиши первое сообщение.</p>
                </div>
              )}
              {messages.map(item => {
                const media = parseMessageMedia(item.content)
                const mediaUrl = mediaUrls[item.id]

                return (
                  <div key={item.id} className={`message ${item.sender_id === userId ? 'outgoing' : ''} ${media ? 'message-with-media' : ''}`}>
                    {item.message_type === 'text' ? (
                      <div>{item.content}</div>
                    ) : media ? (
                      <div className="message-media-content">
                        {mediaUrl === '__unavailable__' ? (
                          <div className="message-media-loading">Вложение сейчас недоступно</div>
                        ) : !mediaUrl ? (
                          <div className="message-media-loading">Загрузка вложения…</div>
                        ) : item.message_type === 'image' ? (
                          <a href={mediaUrl} target="_blank" rel="noreferrer" className="message-media-link">
                            <img className="message-media-image" src={mediaUrl} alt={media.file_name} loading="lazy" />
                          </a>
                        ) : item.message_type === 'video' ? (
                          <video className="message-media-video" src={mediaUrl} controls playsInline preload="metadata" />
                        ) : item.message_type === 'audio' ? (
                          <div className="message-audio-card">
                            <span className="message-audio-icon">♫</span>
                            <div className="message-audio-details">
                              <strong>{media.file_name.startsWith('voice-') ? 'Голосовое сообщение' : media.file_name}</strong>
                              <small>{formatFileSize(media.size)}</small>
                              <audio className="message-media-audio" src={mediaUrl} controls preload="metadata" />
                            </div>
                          </div>
                        ) : (
                          <a className="message-file-link" href={mediaUrl} target="_blank" rel="noreferrer" download={media.file_name}>
                            <span>▤</span>
                            <span><strong>{media.file_name}</strong><small>{formatFileSize(media.size)}</small></span>
                          </a>
                        )}
                        {item.message_type !== 'audio' && (media.caption || item.message_type !== 'file') && (
                          <div className="message-media-caption">{media.caption || media.file_name}</div>
                        )}
                      </div>
                    ) : (
                      <div>{item.content}</div>
                    )}
                    <span className="message-time">
                      {new Date(item.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                      {item.sender_id === userId && (
                        <span className="message-read-state">
                          {peerLastReadAt && new Date(peerLastReadAt).getTime() >= new Date(item.created_at).getTime() ? ' · ✓✓ Прочитано' : ' · ✓ Отправлено'}
                        </span>
                      )}
                    </span>
                  </div>
                )
              })}
              <div ref={messagesEndRef} />
              {showLatestButton && (
                <button type="button" className="scroll-latest-button" onClick={scrollToLatest} title="Перейти к новым сообщениям">
                  ↓ {newMessagesCount > 0 ? <span>{newMessagesCount}</span> : null}
                </button>
              )}
            </section>

            {peerTyping && (
              <div className="typing-indicator"><span /><span /><span /> Собеседник печатает</div>
            )}
            {notice && <div className="notice" onClick={() => setNotice('')}>{notice} ×</div>}
            {chatStates[activeChat.id]?.is_blocked ? (
              <div className="blocked-chat-banner">
                <span>Этот диалог заблокирован на твоём аккаунте.</span>
                <button onClick={() => void toggleBlockChat()}>Разблокировать</button>
              </div>
            ) : (
              <>
              {selectedFiles.length > 0 && (
                <div className="selected-media-strip">
                  {selectedFiles.map((file, index) => (
                    <div className="selected-media-chip" key={`${file.name}-${file.lastModified}-${index}`}>
                      <span>{getMessageMediaType(file) === 'image' ? '▧' : getMessageMediaType(file) === 'video' ? '▶' : getMessageMediaType(file) === 'audio' ? '♫' : '▤'}</span>
                      <span className="selected-media-name">{file.name}</span>
                      <small>{formatFileSize(file.size)}</small>
                      <button type="button" aria-label="Убрать файл" onClick={() => setSelectedFiles(previous => previous.filter((_, itemIndex) => itemIndex !== index))}>×</button>
                    </div>
                  ))}
                </div>
              )}
              <form className="message-composer" onSubmit={sendMessage}>
                <input
                  ref={attachmentInputRef}
                  className="void-hidden-file-input"
                  type="file"
                  multiple
                  accept="image/*,video/*,audio/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.zip"
                  onChange={event => {
                    const files = Array.from(event.target.files ?? [])
                    if (files.length) setSelectedFiles(previous => [...previous, ...files])
                    event.target.value = ''
                  }}
                />
                <button
                  className="attach-button"
                  type="button"
                  title="Фото, видео или файл"
                  onClick={() => attachmentInputRef.current?.click()}
                  disabled={busy}
                >＋</button>
                <input className="message-input" placeholder="Написать сообщение..." value={message} onChange={event => updateMessageDraft(event.target.value)} />
                <button
                  className={`record-button ${recordingVoice ? 'active-record' : ''}`}
                  type="button"
                  title={recordingVoice ? 'Остановить запись' : 'Записать голосовое'}
                  onClick={() => void toggleVoiceRecording()}
                  disabled={busy}
                >{recordingVoice ? '■' : '🎙'}</button>
                <button className="send-button" type="submit" disabled={busy || (!message.trim() && selectedFiles.length === 0)}>↑</button>
              </form>
              </>
            )}
          </>
        ) : tab === 'channels' ? (
          <section className="channel-workspace">
            {showCreateChannel ? (
              <form className="channel-create-form" onSubmit={createChannel}>
                <button type="button" className="channel-back-button" onClick={() => setShowCreateChannel(false)}>← Назад</button>
                <div className="settings-eyebrow">VOID BROADCAST</div>
                <h1>Создать канал</h1>
                <p>Публикуй новости и контент для подписчиков.</p>

                <label className="channel-form-label">Название канала</label>
                <input className="channel-form-input" value={channelName} onChange={event => setChannelName(event.target.value)} placeholder="Например, VOID NEWS" maxLength={80} required />

                <label className="channel-form-label">Публичная ссылка (необязательно)</label>
                <div className="channel-username-input"><span>@</span><input value={channelUsername} onChange={event => setChannelUsername(event.target.value)} placeholder="void_news" maxLength={32} /></div>

                <label className="channel-form-label">Описание</label>
                <textarea className="channel-form-input channel-description-input" value={channelDescription} onChange={event => setChannelDescription(event.target.value)} placeholder="О чём этот канал?" maxLength={500} />

                <label className="channel-form-label">Аватар канала</label>
                <input className="channel-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => setChannelAvatarFile(event.target.files?.[0] ?? null)} />
                {channelAvatarFile && <div className="channel-file-name">Выбрано: {channelAvatarFile.name}</div>}

                <label className="channel-public-option">
                  <input type="checkbox" checked={channelIsPublic} onChange={event => setChannelIsPublic(event.target.checked)} />
                  <span><strong>Публичный канал</strong><small>Любой пользователь VOID сможет найти и читать канал</small></span>
                </label>

                <button className="channel-primary-button" type="submit" disabled={channelBusy || !channelName.trim()}>
                  {channelBusy ? 'Создаём...' : 'Создать канал'}
                </button>
              </form>
            ) : activeChannel ? (
              <>
                <header className="channel-header">
                  <button type="button" className="channel-back-button" onClick={() => setActiveChannel(null)}>← Каналы</button>
                  <div className="channel-header-main">
                    <div className="channel-header-avatar">
                      {activeChannel.avatar_url ? <img src={activeChannel.avatar_url} alt="Аватар канала" /> : activeChannel.name[0]?.toUpperCase() || 'V'}
                    </div>
                    <div className="channel-header-info">
                      <h1>{activeChannel.name}</h1>
                      <p>{activeChannel.username ? '@' + activeChannel.username : activeChannel.is_public ? 'Публичный канал' : 'Приватный канал'} · {(activeChannel.subscriber_count ?? 0).toLocaleString('ru-RU')} подписчиков · {activeChannel.role ? activeChannel.role === 'owner' ? 'Владелец' : activeChannel.role === 'admin' ? 'Администратор' : 'Подписчик' : 'Не подписан'}</p>
                    </div>
                  </div>
                  {(activeChannel.role === 'owner' || activeChannel.role === 'admin') && (
                    <button className="channel-manage-button" onClick={toggleChannelManagement}>
                      {showChannelManagement ? 'Закрыть управление' : 'Управление'}
                    </button>
                  )}
                </header>

                <div className="channel-description-bar">{activeChannel.description || 'Описание канала не добавлено.'}</div>

                {showChannelManagement && (activeChannel.role === 'owner' || activeChannel.role === 'admin') && (
                  <div className="channel-management-panel">
                    <h3>Управление каналом</h3>
                    <div className="channel-subscriber-summary">
                      <strong>{(activeChannel.subscriber_count ?? 0).toLocaleString('ru-RU')}</strong>
                      <span>подписчиков</span>
                    </div>
                    {activeChannel.role === 'owner' && (
                      <form className="channel-edit-form" onSubmit={saveChannelSettings}>
                        <label>Название канала</label>
                        <input value={channelEditName} onChange={event => setChannelEditName(event.target.value)} maxLength={80} required />
                        <label>Публичная ссылка</label>
                        <div className="channel-username-input"><span>@</span><input value={channelEditUsername} onChange={event => setChannelEditUsername(event.target.value)} maxLength={32} placeholder="channel_name" /></div>
                        <label>Описание</label>
                        <textarea value={channelEditDescription} onChange={event => setChannelEditDescription(event.target.value)} maxLength={500} />
                        <label className="channel-public-option"><input type="checkbox" checked={channelEditPublic} onChange={event => setChannelEditPublic(event.target.checked)} /><span><strong>Публичный канал</strong><small>Разрешить поиск канала внутри VOID</small></span></label>
                        <label>Новый аватар</label>
                        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => setChannelEditAvatarFile(event.target.files?.[0] ?? null)} />
                        <button className="channel-save-button" type="submit" disabled={channelBusy || !channelEditName.trim()}>{channelBusy ? 'Сохраняю...' : 'Сохранить настройки'}</button>
                      </form>
                    )}
                    {activeChannel.role === 'owner' && (
                      <button type="button" className="channel-delete-button" onClick={() => void deleteChannel()}>Удалить канал</button>
                    )}
                    <form className="channel-admin-form" onSubmit={inviteChannelMember}>
                      <input value={channelInviteUsername} onChange={event => setChannelInviteUsername(event.target.value)} placeholder="Добавить подписчика по username" />
                      <button type="submit">Добавить участника</button>
                    </form>
                    {activeChannel.role === 'owner' && (
                      <form className="channel-admin-form" onSubmit={addChannelAdmin}>
                        <input value={channelAdminUsername} onChange={event => setChannelAdminUsername(event.target.value)} placeholder="Username нового администратора" />
                        <button type="submit">Добавить администратора</button>
                      </form>
                    )}
                    <div className="channel-member-list">
                      {channelMembers.map(member => (
                        <div className="channel-member-row" key={member.user_id}>
                          <div className="channel-member-avatar">{member.avatar_url ? <img src={member.avatar_url} alt="" /> : member.username[0]?.toUpperCase()}</div>
                          <div className="channel-member-name"><strong>@{member.username}</strong><small>{member.role === 'owner' ? 'Владелец' : member.role === 'admin' ? 'Администратор' : 'Подписчик'}</small></div>
                          {member.role !== 'owner' && (
                            (activeChannel.role === 'owner' || (activeChannel.role === 'admin' && member.role === 'subscriber')) && (
                              <button onClick={() => void removeChannelMember(member)}>
                                {member.role === 'admin' ? 'Снять права' : 'Удалить'}
                              </button>
                            )
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="channel-post-list">
                  {channelPosts.length === 0 ? (
                    <div className="channel-empty-state"><div>✦</div><h2>Канал только начинается</h2><p>Здесь появятся публикации и обновления.</p></div>
                  ) : channelPosts.map(post => (
                    <article className="channel-post-card" key={post.id}>
                      <div className="channel-post-meta">VOID CHANNEL · {new Date(post.created_at).toLocaleString('ru-RU')}</div>
                      <div className="channel-post-content">{post.content}</div>
                    </article>
                  ))}
                </div>

                {!activeChannel.role ? (
                  <div className="channel-bottom-actions">
                    <button className="channel-primary-button" onClick={() => void joinChannel(activeChannel)}>Подписаться на канал</button>
                  </div>
                ) : activeChannel.role === 'owner' || activeChannel.role === 'admin' ? (
                  <form className="channel-publish-form" onSubmit={sendChannelPost}>
                    <textarea value={channelPostText} onChange={event => setChannelPostText(event.target.value)} placeholder="Написать публикацию..." maxLength={10000} />
                    <button type="submit" disabled={channelBusy || !channelPostText.trim()}>Опубликовать</button>
                  </form>
                ) : (
                  <div className="channel-bottom-actions"><button className="channel-leave-button" onClick={() => void leaveChannel()}>Отписаться</button></div>
                )}
              </>
            ) : (
              <div className="channel-discovery">
                <div className="welcome-logo">VOID</div>
                <h1>Каналы VOID</h1>
                <p>Публичные каналы, новости и сообщества.</p>
                <button className="channel-primary-button" onClick={() => setShowCreateChannel(true)}>＋ Создать канал</button>
                <div className="channel-discovery-grid">
                  {channels.filter(channel => `${channel.name} ${channel.username ?? ''}`.toLowerCase().includes(search.toLowerCase())).map(channel => (
                    <button className="channel-discovery-card" key={channel.id} onClick={() => selectChannel(channel)}>
                      <div className="channel-header-avatar">{channel.avatar_url ? <img src={channel.avatar_url} alt="" /> : channel.name[0]?.toUpperCase()}</div>
                      <strong>{channel.name}</strong>
                      <small>{channel.username ? '@' + channel.username : 'Канал VOID'}</small>
                      <span>{(channel.subscriber_count ?? 0).toLocaleString('ru-RU')} подписчиков · {channel.role ? channel.role === 'owner' ? 'Владелец' : channel.role === 'admin' ? 'Администратор' : 'Подписан' : 'Открытый канал'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : tab === 'settings' ? (
          <section className="settings-workspace">
            <div className="settings-workspace-header">
              <div className="settings-eyebrow">VOID CONTROL CENTER</div>
              <h1>{sectionTitle[settingsSection]}</h1>
              <p>Управление аккаунтом и приложением VOID.</p>
            </div>

            {settingsSection === 'main' && (
              <div className="settings-content-grid">
                {settingsItems.slice(0, 4).map(item => (
                  <button key={item.id} className="settings-feature-card" onClick={() => setSettingsSection(item.id)}>
                    <span>{item.icon}</span><strong>{item.title}</strong><small>Открыть настройки раздела</small>
                  </button>
                ))}
              </div>
            )}

            {settingsSection === 'profile' && (
              <div className="settings-card void-profile-settings-card">
                <ProfileEditor
                  userId={userId}
                  profile={myProfile}
                  onSaved={setMyProfile}
                  onNotice={showNotice}
                />
                <div className="profile-detail">
                  <span>VOID ID</span>
                  <strong>{userId}</strong>
                  <button className="small-action" type="button" onClick={() => void copyText(userId)}>Копировать ID</button>
                </div>
              </div>
            )}

            {settingsSection === 'privacy' && (
              <div className="settings-card">
                <div className="settings-info warning-info">
                  Эти параметры сохраняются на этом устройстве. Они пока не меняют серверные политики Supabase, видимость профиля для других пользователей или доставку сообщений.
                </div>
                <SettingsToggle label="Скрывать статус онлайн" description="Локальное предпочтение приватности" checked={!privacy.showOnline} onChange={() => setPrivacy(value => ({ ...value, showOnline: !value.showOnline }))} />
                <SettingsToggle label="Скрывать время последней активности" checked={!privacy.showLastSeen} onChange={() => setPrivacy(value => ({ ...value, showLastSeen: !value.showLastSeen }))} />
                <SettingsToggle label="Не показывать профиль в поиске" checked={!privacy.profileDiscoverable} onChange={() => setPrivacy(value => ({ ...value, profileDiscoverable: !value.profileDiscoverable }))} />
                <SettingsToggle label="Отключить отметки о прочтении" checked={!privacy.readReceipts} onChange={() => setPrivacy(value => ({ ...value, readReceipts: !value.readReceipts }))} />
                <SettingsToggle label="Разрешить аудиозвонки" checked={privacy.allowCalls} onChange={() => setPrivacy(value => ({ ...value, allowCalls: !value.allowCalls }))} />
                <SettingsToggle label="Принимать сообщения от незнакомых" checked={privacy.allowUnknownMessages} onChange={() => setPrivacy(value => ({ ...value, allowUnknownMessages: !value.allowUnknownMessages }))} />
                <SettingsToggle label="Скрывать текст уведомлений" checked={privacy.hideMessagePreview} onChange={() => setPrivacy(value => ({ ...value, hideMessagePreview: !value.hideMessagePreview }))} />
              </div>
            )}

            {settingsSection === 'appearance' && (
              <div className="settings-card">
                <div className="appearance-preview"><div className="appearance-preview-logo">VOID</div><span>{themePresets[themeName].label}</span><small>Активная тема</small></div>
                <label className="theme-control-row"><span><strong>Цветовая тема</strong><small>Меняет акцент и цвета сообщений</small></span><select className="settings-select" value={themeName} onChange={event => setThemeName(event.target.value as ThemeName)}>{Object.entries(themePresets).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}</select></label>
                <div className="theme-swatches">{Object.entries(themePresets).map(([id, preset]) => <button key={id} type="button" title={preset.label} aria-label={preset.label} className={themeName === id ? 'selected' : ''} style={{ background: preset.accent }} onClick={() => setThemeName(id as ThemeName)} />)}</div>
                <label className="theme-control-row"><span><strong>Размер текста сообщений</strong><small>{messageFontSize}px</small></span><input className="void-range" type="range" min="12" max="18" value={messageFontSize} onChange={event => setMessageFontSize(Number(event.target.value))} /></label>
                <label className="theme-control-row"><span><strong>Закругление сообщений</strong><small>{messageRadius}px</small></span><input className="void-range" type="range" min="8" max="28" value={messageRadius} onChange={event => setMessageRadius(Number(event.target.value))} /></label>
                <SettingsToggle label="Компактный режим" description="Уменьшить расстояния между элементами" checked={compactMode} onChange={() => setCompactMode(value => !value)} />
                <SettingsToggle label="Анимации интерфейса" description="Плавные переходы и эффекты" checked={animations} onChange={() => setAnimations(value => !value)} />
              </div>
            )}

            {settingsSection === 'notifications' && (
              <div className="settings-card">
                <SettingsToggle label="Уведомления о сообщениях" checked={messageNotifications} onChange={() => setMessageNotifications(value => !value)} />
                <SettingsToggle label="Уведомления о звонках" checked={callNotifications} onChange={() => setCallNotifications(value => !value)} />
                <SettingsToggle label="Звуки приложения" checked={soundEnabled} onChange={() => setSoundEnabled(value => !value)} />
                <div className="settings-info">Здесь пока сохраняются предпочтения интерфейса. Push-доставка и реальные системные уведомления требуют отдельной настройки браузера и сервера.</div>
              </div>
            )}

            {settingsSection === 'storage' && (
              <div className="settings-card">
                <div className="storage-visual"><div><strong>Хранилище VOID</strong><span>Медиа и документы</span></div><div className="storage-icon">▤</div></div>
                <div className="settings-info">Управление загруженными фото, видео, голосовыми сообщениями и файлами появится после подключения медиа-хранилища.</div>
              </div>
            )}

            {settingsSection === 'devices' && (
              <div className="settings-card">
                <div className="device-item"><span className="device-icon">▣</span><div><strong>Текущий сеанс</strong><span>Этот браузер · Аккаунт авторизован</span></div><span className="device-current">АКТИВЕН</span></div>
                <div className="settings-info">Управление отдельными сеансами подключим через серверную проверку сессий.</div>
              </div>
            )}

            {settingsSection === 'language' && (
              <div className="settings-card">
                <label className="setting-row">
                  <div className="setting-row-text"><div className="setting-row-title">Язык интерфейса</div><div className="setting-row-description">Выбери предпочтительный язык</div></div>
                  <select className="settings-select" value={language} onChange={event => setLanguage(event.target.value)}>
                    <option value="ru">Русский</option><option value="en">English</option><option value="pl">Polski</option><option value="uk">Українська</option>
                  </select>
                </label>
                <div className="settings-info">Пока выбор сохраняется только в состоянии текущей страницы. Полный перевод интерфейса будет отдельным этапом.</div>
              </div>
            )}

            {settingsSection === 'help' && (
              <div className="settings-card">
                <div className="help-logo">VOID</div><h2>Приватная связь без лишних данных.</h2>
                <p>VOID — мессенджер с регистрацией по собственному идентификатору аккаунта.</p>
                <div className="profile-detail"><span>ВЕРСИЯ</span><strong>Early Access</strong></div>
                <div className="profile-detail"><span>АККАУНТ</span><strong>{userId.slice(0, 8).toUpperCase()}</strong></div>
              </div>
            )}
            {notice && <div className="notice" onClick={() => setNotice('')}>{notice} ×</div>}
          </section>
        ) : tab === 'newchat' ? (
          <div className="welcome-screen"><div className="welcome-logo">VOID</div><h1>Новый диалог</h1><p>Найди пользователя по username и начни приватную переписку.</p></div>
        ) : (
          <div className="welcome-screen"><div className="welcome-logo">VOID</div><h1>Твоя приватная связь</h1><p>Выбери диалог или создай новый по username.</p></div>
        )}
      </main>

      {profileOpen && profileToShow && (
        <div className="void-profile-overlay" onClick={() => setProfileOpen(false)}>
          <section className="void-profile-card void-profile-card-custom" onClick={event => event.stopPropagation()}>
            <button className="void-profile-close" onClick={() => setProfileOpen(false)} aria-label="Закрыть">×</button>
            <div
              className="void-profile-hero"
              style={{
                backgroundImage: profileToShow.profile_background_url
                  ? `linear-gradient(180deg, rgba(20,15,35,.05), rgba(20,15,35,.78)), url("${profileToShow.profile_background_url}")`
                  : ({
                      violet: 'linear-gradient(135deg, #332064 0%, #753bd1 48%, #e08bcb 100%)',
                      ocean: 'linear-gradient(135deg, #123b62 0%, #1679a4 52%, #70d7cf 100%)',
                      sunset: 'linear-gradient(135deg, #64264f 0%, #ca5b65 52%, #ffb36b 100%)',
                      emerald: 'linear-gradient(135deg, #174b42 0%, #18846e 52%, #8ad9a5 100%)',
                      rose: 'linear-gradient(135deg, #522747 0%, #a34a82 52%, #f6a4b8 100%)',
                      graphite: 'linear-gradient(135deg, #292b39 0%, #555b70 52%, #a3a6b8 100%)',
                    } as Record<string, string>)[profileToShow.profile_theme ?? 'violet'] ?? 'linear-gradient(135deg, #332064, #753bd1, #e08bcb)',
              }}
            >
              <div className="void-profile-avatar">
                {profileToShow.avatar_url ? <img src={profileToShow.avatar_url} alt="Аватар пользователя" /> : profileToShow.username[0]?.toUpperCase() || 'V'}
              </div>
              <div className="void-profile-name-row">
                <div className="void-profile-name">
                  {[profileToShow.first_name, profileToShow.last_name].filter(Boolean).join(' ') || '@' + profileToShow.username}
                </div>
                {profileToShow.profile_emoji && <img className="void-profile-name-emoji" src={profileToShow.profile_emoji} alt="Эмодзи профиля" />}
              </div>
              <div className="void-profile-username">@{profileToShow.username}</div>
              <div className="void-profile-status">{presenceByUser[profileToShow.id]?.show_online ? '● В сети' : 'Пользователь VOID'}</div>
            </div>
            <div className="void-profile-details">
              <div className="void-profile-field"><span>О СЕБЕ</span><strong>{profileToShow.about || 'Пользователь пока ничего не рассказал о себе.'}</strong></div>
              <div className="void-profile-field"><span>VOID ID</span><strong>{profileToShow.id}</strong></div>
              <button className="void-profile-action" onClick={() => void copyText(profileToShow.id)}>Копировать VOID ID</button>
              <button className="void-profile-action secondary" onClick={() => setProfileOpen(false)}>Вернуться в чат</button>
            </div>
          </section>
        </div>
      )}

      <CallOverlay
        {...voiceCalls}
        userId={userId}
        peerName={activeChat?.otherUser?.username ?? 'Пользователь VOID'}
      />
    </div>
  )
}

export default App
