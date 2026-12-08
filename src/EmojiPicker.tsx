import { useEffect, useMemo, useState } from 'react'
import './EmojiPicker.css'

export type VoidEmoji = {
  id: string
  pack: string
  name: string
  type: 'png' | 'gif' | string
  src: string
}

type EmojiPickerProps = {
  value?: string | null
  onSelect: (emoji: VoidEmoji) => void
  onClose?: () => void
}

const packLabels: Record<string, string> = {
  riina: 'Riina Pack',
  'all-discord': 'All Discord Needs',
  'server-utility': 'Server Utility',
}

export default function EmojiPicker({ value, onSelect, onClose }: EmojiPickerProps) {
  const [items, setItems] = useState<VoidEmoji[]>([])
  const [pack, setPack] = useState('all')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function loadManifest() {
      try {
        const response = await fetch('/emoji-packs/manifest.json', { cache: 'no-store' })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json() as VoidEmoji[]
        if (!Array.isArray(data)) throw new Error('Invalid emoji manifest')
        if (!cancelled) setItems(data)
      } catch (error) {
        console.error('Emoji manifest error:', error)
        if (!cancelled) setLoadError('Не удалось загрузить каталог. Проверь public/emoji-packs/manifest.json.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadManifest()
    return () => { cancelled = true }
  }, [])

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return items.filter(item => {
      const matchesPack = pack === 'all' || item.pack === pack
      const matchesQuery = !normalized || item.name.toLowerCase().includes(normalized)
      return matchesPack && matchesQuery
    })
  }, [items, pack, query])

  return (
    <div className="void-emoji-picker" role="dialog" aria-label="Выбор эмодзи">
      <div className="void-emoji-picker-head">
        <strong>VOID EMOJI</strong>
        {onClose && <button type="button" onClick={onClose} aria-label="Закрыть">×</button>}
      </div>

      <input
        className="void-emoji-search"
        value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder="Поиск эмодзи..."
      />

      <div className="void-emoji-tabs">
        <button type="button" className={pack === 'all' ? 'active' : ''} onClick={() => setPack('all')}>Все</button>
        {Object.entries(packLabels).map(([id, label]) => (
          <button type="button" key={id} className={pack === id ? 'active' : ''} onClick={() => setPack(id)}>{label}</button>
        ))}
      </div>

      {loading ? (
        <div className="void-emoji-message">Загружаем эмодзи…</div>
      ) : loadError ? (
        <div className="void-emoji-message error">{loadError}</div>
      ) : filtered.length === 0 ? (
        <div className="void-emoji-message">Ничего не найдено</div>
      ) : (
        <div className="void-emoji-grid">
          {filtered.map(item => (
            <button
              type="button"
              key={item.id}
              className={`void-emoji-item ${value === item.src ? 'selected' : ''}`}
              title={item.name}
              aria-label={item.name}
              onClick={() => onSelect(item)}
            >
              <img src={item.src} alt={item.name} loading="lazy" />
            </button>
          ))}
        </div>
      )}

      <div className="void-emoji-picker-foot">{filtered.length} эмодзи · PNG и GIF</div>
    </div>
  )
}
