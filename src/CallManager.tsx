
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'

type CallSession = {
  id: string
  conversation_id: string
  caller_id: string
  callee_id: string
  status: 'ringing' | 'accepted' | 'rejected' | 'ended' | 'missed'
  answered_at: string | null
}

type CallPhase = 'idle' | 'incoming' | 'calling' | 'connecting' | 'active'

type ChatTarget = {
  id: string
  type: 'direct' | 'group'
  members: string[]
}

type Signal = {
  id: string
  call_id: string
  sender_id: string
  recipient_id: string
  signal_type: 'offer' | 'answer' | 'ice'
  payload: RTCSessionDescriptionInit | RTCIceCandidateInit
}

export function useVoiceCalls(userId: string) {
  const [call, setCall] = useState<CallSession | null>(null)
  const [phase, setPhase] = useState<CallPhase>('idle')
  const [muted, setMuted] = useState(false)
  const [speaker, setSpeaker] = useState(true)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')

  const peerRef = useRef<RTCPeerConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null)
  const callRef = useRef<CallSession | null>(null)
  const phaseRef = useRef<CallPhase>('idle')
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([])
  const processedSignalsRef = useRef<Set<string>>(new Set())

  // Audio system
  const audioContextRef = useRef<AudioContext | null>(null)
  const ringIntervalRef = useRef<number | null>(null)
  const ringTimeoutRef = useRef<number | null>(null)

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext()
    }

    return audioContextRef.current
  }, [])

  const unlockAudio = useCallback(async () => {
    try {
      const context = getAudioContext()

      if (context.state === 'suspended') {
        await context.resume()
      }
    } catch (err) {
      console.warn('Audio unavailable:', err)
    }
  }, [getAudioContext])

  const playTone = useCallback((
    frequency: number,
    duration = 0.18,
    volume = 0.12
  ) => {
    try {
      const context = getAudioContext()

      if (context.state !== 'running') return

      const oscillator = context.createOscillator()
      const gain = context.createGain()

      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(
        frequency,
        context.currentTime
      )

      gain.gain.setValueAtTime(0.001, context.currentTime)
      gain.gain.exponentialRampToValueAtTime(
        volume,
        context.currentTime + 0.025
      )
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        context.currentTime + duration
      )

      oscillator.connect(gain)
      gain.connect(context.destination)

      oscillator.start()
      oscillator.stop(context.currentTime + duration + 0.03)
    } catch (err) {
      console.warn('Call sound error:', err)
    }
  }, [getAudioContext])

  const stopRingtone = useCallback(() => {
    if (ringIntervalRef.current !== null) {
      window.clearInterval(ringIntervalRef.current)
      ringIntervalRef.current = null
    }

    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current)
      ringTimeoutRef.current = null
    }
  }, [])

  const startRingtone = useCallback(() => {
    stopRingtone()

    const ring = () => {
      playTone(740, 0.28, 0.09)

      ringTimeoutRef.current = window.setTimeout(() => {
        playTone(587, 0.32, 0.09)
      }, 350)
    }

    ring()
    ringIntervalRef.current = window.setInterval(ring, 1900)
  }, [playTone, stopRingtone])

  const setCurrentPhase = (value: CallPhase) => {
    phaseRef.current = value
    setPhase(value)
  }

  // Reset call state
  const cleanup = useCallback(() => {
    stopRingtone()

    peerRef.current?.close()
    peerRef.current = null

    localStreamRef.current?.getTracks().forEach(track => track.stop())
    localStreamRef.current = null

    callRef.current = null
    pendingIceRef.current = []
    processedSignalsRef.current.clear()

    setRemoteStream(null)
    setCall(null)
    setMuted(false)
    setSpeaker(true)
    setSeconds(0)
    setCurrentPhase('idle')
  }, [stopRingtone])

  // Send WebRTC signal
  const sendSignal = useCallback(async (
    currentCall: CallSession,
    type: Signal['signal_type'],
    payload: RTCSessionDescriptionInit | RTCIceCandidateInit
  ) => {
    const recipientId = currentCall.caller_id === userId
      ? currentCall.callee_id
      : currentCall.caller_id

    const { error: insertError } = await supabase
      .from('call_signals')
      .insert({
        call_id: currentCall.id,
        sender_id: userId,
        recipient_id: recipientId,
        signal_type: type,
        payload,
      })

    if (insertError) {
      console.error('Call signal error:', insertError)
      setError('Ошибка передачи сигнала: ' + insertError.message)
    }
  }, [userId])

  // Process ICE candidates received before remote description
  const flushPendingIce = useCallback(async () => {
    const peer = peerRef.current

    if (!peer?.remoteDescription) return

    const pending = [...pendingIceRef.current]
    pendingIceRef.current = []

    for (const candidate of pending) {
      try {
        await peer.addIceCandidate(new RTCIceCandidate(candidate))
      } catch (err) {
        console.error('ICE candidate error:', err)
      }
    }
  }, [])

  // Handle incoming WebRTC signals
  const handleSignal = useCallback(async (signal: Signal) => {
    if (processedSignalsRef.current.has(signal.id)) return

    processedSignalsRef.current.add(signal.id)

    const peer = peerRef.current
    if (!peer) return

    try {
      if (signal.signal_type === 'answer') {
        await peer.setRemoteDescription(
          new RTCSessionDescription(
            signal.payload as RTCSessionDescriptionInit
          )
        )

        await flushPendingIce()
        setCurrentPhase('connecting')
      }

      if (signal.signal_type === 'ice') {
        const candidate = signal.payload as RTCIceCandidateInit

        if (peer.remoteDescription) {
          await peer.addIceCandidate(new RTCIceCandidate(candidate))
        } else {
          pendingIceRef.current.push(candidate)
        }
      }
    } catch (err) {
      console.error('Signal processing error:', err)
      setError('Ошибка соединения WebRTC')
    }
  }, [flushPendingIce])

  // Attach remote audio
  useEffect(() => {
    if (!remoteAudioRef.current) return

    remoteAudioRef.current.srcObject = remoteStream
    remoteAudioRef.current.volume = speaker ? 1 : 0

    if (remoteStream) {
      remoteAudioRef.current.play().catch(err => {
        console.warn('Audio playback requires interaction:', err)
      })
    }
  }, [remoteStream, speaker])

  // Subscribe to calls and signals
  useEffect(() => {
    if (!userId) return

    const callsChannel = supabase
      .channel('void-calls-' + userId)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'call_sessions',
        },
        payload => {
          const incoming = payload.new as CallSession

          if (payload.eventType === 'INSERT') {
            if (
              incoming.callee_id === userId &&
              incoming.status === 'ringing' &&
              phaseRef.current === 'idle'
            ) {
              callRef.current = incoming
              setCall(incoming)
              setCurrentPhase('incoming')

              void unlockAudio()
              startRingtone()
            }
          }

          if (
            payload.eventType === 'UPDATE' &&
            callRef.current?.id === incoming.id
          ) {
            setCall(incoming)

            if (incoming.status === 'accepted') {
              stopRingtone()
              playTone(880, 0.22, 0.1)
              setCurrentPhase('connecting')
            }

            if (
              ['rejected', 'ended', 'missed'].includes(incoming.status)
            ) {
              stopRingtone()

              playTone(
                incoming.status === 'rejected' ? 440 : 330,
                0.3,
                0.1
              )

              cleanup()
            }
          }
        }
      )
      .subscribe()

    const signalsChannel = supabase
      .channel('void-signals-' + userId)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'call_signals',
          filter: 'recipient_id=eq.' + userId,
        },
        payload => {
          const signal = payload.new as Signal

          if (signal.call_id === callRef.current?.id) {
            void handleSignal(signal)
          }
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(callsChannel)
      void supabase.removeChannel(signalsChannel)
      cleanup()
    }
  }, [
    userId,
    handleSignal,
    cleanup,
    unlockAudio,
    startRingtone,
    stopRingtone,
    playTone,
  ])

  // Call duration timer
  useEffect(() => {
    if (phase !== 'active' || !call?.answered_at) return

    const update = () => {
      setSeconds(
        Math.max(
          0,
          Math.floor(
            (Date.now() - new Date(call.answered_at!).getTime()) / 1000
          )
        )
      )
    }

    update()

    const timer = window.setInterval(update, 1000)

    return () => window.clearInterval(timer)
  }, [phase, call?.answered_at])

  // Create WebRTC connection
  const createPeer = useCallback((
    currentCall: CallSession,
    stream: MediaStream
  ) => {
    const peer = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    })

    peerRef.current = peer

    stream.getTracks().forEach(track => {
      peer.addTrack(track, stream)
    })

    peer.onicecandidate = event => {
      if (event.candidate) {
        void sendSignal(
          currentCall,
          'ice',
          event.candidate.toJSON()
        )
      }
    }

    peer.ontrack = event => {
      setRemoteStream(event.streams[0])
    }

    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') {
        setCurrentPhase('active')
      }

      if (
        peer.connectionState === 'failed' ||
        peer.connectionState === 'closed'
      ) {
        setError('Соединение потеряно')
      }
    }

    return peer
  }, [sendSignal])

  // Finish or reject call
  const finishCall = useCallback(async (
    status: 'rejected' | 'ended'
  ) => {
    const currentCall = callRef.current

    if (!currentCall) return

    const { error: updateError } = await supabase
      .from('call_sessions')
      .update({ status })
      .eq('id', currentCall.id)

    if (updateError) {
      setError('Не удалось завершить звонок: ' + updateError.message)
      return
    }

    cleanup()
  }, [cleanup])

  // Start outgoing call
  const startCall = useCallback(async (chat: ChatTarget | null) => {
    if (
      !chat ||
      chat.type !== 'direct' ||
      phaseRef.current !== 'idle'
    ) {
      setError('Звонки доступны только в личных диалогах')
      return
    }

    const calleeId = chat.members.find(id => id !== userId)

    if (!calleeId) {
      setError('Не найден собеседник')
      return
    }

    try {
      setError('')

      await unlockAudio()
      stopRingtone()

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      })

      localStreamRef.current = stream

      const { data, error: createError } = await supabase
        .from('call_sessions')
        .insert({
          conversation_id: chat.id,
          caller_id: userId,
          callee_id: calleeId,
          status: 'ringing',
        })
        .select('*')
        .single()

      if (createError) throw createError

      const newCall = data as CallSession

      callRef.current = newCall
      setCall(newCall)
      setCurrentPhase('calling')

      startRingtone()

      const peer = createPeer(newCall, stream)
      const offer = await peer.createOffer()

      await peer.setLocalDescription(offer)
      await sendSignal(newCall, 'offer', offer)
    } catch (err) {
      console.error('Start call error:', err)

      const details = err as {
        message?: string
        details?: string
        hint?: string
        code?: string
      }

      const message =
        details?.message ||
        (err instanceof Error ? err.message : '') ||
        String(err)

      setError(
        [message, details?.details, details?.hint, details?.code]
          .filter(Boolean)
          .join(' | ')
      )

      cleanup()
    }
  }, [
    userId,
    createPeer,
    sendSignal,
    cleanup,
    unlockAudio,
    stopRingtone,
    startRingtone,
  ])

  // Accept incoming call
  const acceptCall = useCallback(async () => {
    const currentCall = callRef.current

    if (!currentCall || phaseRef.current !== 'incoming') return

    try {
      setError('')

      await unlockAudio()
      stopRingtone()

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      })

      localStreamRef.current = stream

      const peer = createPeer(currentCall, stream)

      const { data, error: fetchError } = await supabase
        .from('call_signals')
        .select('*')
        .eq('call_id', currentCall.id)
        .eq('signal_type', 'offer')
        .order('created_at', { ascending: true })
        .limit(1)
        .single()

      if (fetchError) throw fetchError

      const offer = data as Signal

      await peer.setRemoteDescription(
        new RTCSessionDescription(
          offer.payload as RTCSessionDescriptionInit
        )
      )

      const { data: iceRows } = await supabase
        .from('call_signals')
        .select('*')
        .eq('call_id', currentCall.id)
        .eq('signal_type', 'ice')

      for (const row of (iceRows ?? []) as Signal[]) {
        const candidate = row.payload as RTCIceCandidateInit

        try {
          await peer.addIceCandidate(new RTCIceCandidate(candidate))
        } catch (err) {
          console.warn('ICE candidate skipped:', err)
        }
      }

      const answer = await peer.createAnswer()

      await peer.setLocalDescription(answer)

      const { error: updateError } = await supabase
        .from('call_sessions')
        .update({ status: 'accepted' })
        .eq('id', currentCall.id)

      if (updateError) throw updateError

      await sendSignal(currentCall, 'answer', answer)
      setCurrentPhase('connecting')
    } catch (err) {
      console.error('Accept call error:', err)

      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось принять звонок'
      )

      await finishCall('rejected')
    }
  }, [
    createPeer,
    sendSignal,
    finishCall,
    unlockAudio,
    stopRingtone,
  ])

  // Mute and unmute microphone
  const toggleMute = () => {
    const stream = localStreamRef.current

    if (!stream) return

    const next = !muted

    stream.getAudioTracks().forEach(track => {
      track.enabled = !next
    })

    setMuted(next)
    playTone(next ? 390 : 690, 0.1, 0.07)
  }

  const toggleSpeaker = () => {
    setSpeaker(value => !value)
  }

  return {
    call,
    phase,
    muted,
    speaker,
    seconds,
    error,
    remoteAudioRef,
    startCall,
    acceptCall,
    rejectCall: () => finishCall('rejected'),
    endCall: () => finishCall('ended'),
    toggleMute,
    toggleSpeaker,
    clearError: () => setError(''),
  }
}

type CallOverlayProps = ReturnType<typeof useVoiceCalls> & {
  userId: string
  peerName: string
}

export function CallOverlay({
  phase,
  muted,
  speaker,
  seconds,
  error,
  remoteAudioRef,
  acceptCall,
  rejectCall,
  endCall,
  toggleMute,
  toggleSpeaker,
  clearError,
  peerName,
}: CallOverlayProps) {
  if (phase === 'idle' && !error) return null

  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  return (
    <div className="void-call-layer">
      <div className="void-call-card">
        <div className="void-call-brand">VOID CALL</div>

        <div className="void-call-avatar">
          {peerName[0]?.toUpperCase() || 'V'}
        </div>

        <h2>{peerName}</h2>

        <div className="void-call-status">
          {phase === 'incoming' && 'Входящий вызов'}
          {phase === 'calling' && 'Вызов...'}
          {phase === 'connecting' && 'Соединение...'}
          {phase === 'active' && time}
        </div>

        {error && (
          <button className="void-call-error" onClick={clearError}>
            {error} ×
          </button>
        )}

        <audio ref={remoteAudioRef} autoPlay playsInline />

        <div className="void-call-actions">
          {phase === 'incoming' ? (
            <>
              <button
                className="void-call-button decline"
                onClick={() => void rejectCall()}
              >
                ✕
                <span>Отклонить</span>
              </button>

              <button
                className="void-call-button accept"
                onClick={() => void acceptCall()}
              >
                ☎
                <span>Принять</span>
              </button>
            </>
          ) : (
            <>
              {phase === 'active' && (
                <>
                  <button
                    className={`void-call-button ${muted ? 'selected' : ''}`}
                    onClick={toggleMute}
                  >
                    {muted ? '🔇' : '🎙'}
                    <span>{muted ? 'Включить' : 'Микрофон'}</span>
                  </button>

                  <button
                    className={`void-call-button ${!speaker ? 'selected' : ''}`}
                    onClick={toggleSpeaker}
                  >
                    {speaker ? '🔊' : '🔈'}
                    <span>Динамик</span>
                  </button>
                </>
              )}

              <button
                className="void-call-button decline"
                onClick={() => void endCall()}
              >
                ✕
                <span>Завершить</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
