'use client'

import { useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import {
  runMeeting,
  sendUserMessage as apiSendMessage,
  generateSummary,
  injectEvent,
  getSession,
} from '@/lib/api/debate'
import { getErrorMessage } from '@/lib/api/client'
import LiveGraph from '@/components/live-graph'
import type { ApiMessage, SessionPayload, SetupData, RoomAgent } from '@/lib/types'

interface Message {
  id: string
  agent: string
  role: string
  content: string
  timestamp: string
  isUser: boolean
  round: number
}

interface Agent {
  name: string
  role: string
  stance: string
  knowledgeBase?: string
}

function mapApiMessage(m: ApiMessage): Message {
  return {
    id: m.id || `msg_${Date.now()}_${Math.random()}`,
    agent: m.agent || m.agent_name || 'Unknown',
    role: m.role || m.agent_role || 'Participant',
    content: m.content,
    timestamp: m.created_at || new Date().toLocaleTimeString(),
    isUser: Boolean(m.isUser ?? m.is_user),
    round: m.meeting ?? m.round ?? m.round_num ?? 0,
  }
}

export default function DebatePage() {
  const params = useParams()
  const router = useRouter()
  const chatRef = useRef<HTMLDivElement>(null)
  const sessionId = (params.roomId as string) || ''

  const [room, setRoom] = useState<SetupData | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [userInput, setUserInput] = useState('')
  const [round, setRound] = useState(0)
  const [maxRounds, setMaxRounds] = useState(1)
  const [isDebating, setIsDebating] = useState(false)
  const [isComplete, setIsComplete] = useState(false)
  const [sending, setSending] = useState(false)
  const [activeAgent, setActiveAgent] = useState<string | undefined>(undefined)
  const [viewMode, setViewMode] = useState<'split' | 'graph' | 'chat'>('split')
  const [showEventInjector, setShowEventInjector] = useState(false)
  const [eventText, setEventText] = useState('')
  const [eventNote, setEventNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [generatingSummary, setGeneratingSummary] = useState(false)

  useEffect(() => {
    let cancelled = false

    const applySession = (data: SessionPayload, storedRoom?: SetupData | null) => {
      const config = data?.config || {}
      const total = config.total_meetings || storedRoom?.meetings || 1
      const current = config.current_meeting || 0
      setMaxRounds(total)
      setRound(current)
      setIsComplete(config.status === 'completed' || current >= total)
      if (Array.isArray(data?.messages)) {
        setMessages(data.messages.map(mapApiMessage))
      }
      setRoom({
        sessionId: data?.session_id || storedRoom?.sessionId || sessionId,
        userRole: config.user_role || storedRoom?.userRole || 'User',
        topic: config.topic || storedRoom?.topic || '',
        sessionMode: config.session_mode || storedRoom?.sessionMode || 'debate',
        environment: config.environment || storedRoom?.environment || 'boardroom',
        duration: config.simulate_duration || storedRoom?.duration || '1 month',
        frequency: config.meeting_frequency || storedRoom?.frequency || 'Weekly',
        meetings: total,
        agents: (data?.agents || storedRoom?.agents || []).map((a: RoomAgent) => ({
          name: a.name,
          role: a.role,
          stance: a.stance || 'Neutral',
          knowledgeBase: a.knowledge_base || a.knowledgeBase || '',
        })),
      })
    }

    const load = async () => {
      const raw = sessionStorage.getItem('mindtable_room')
      const stored = raw ? JSON.parse(raw) as SetupData : null
      const sid = stored?.sessionId || sessionId

      if (sid && sid !== 'new' && sid !== 'active') {
        try {
          const res = await getSession(sid)
          if (!cancelled && res?.data) {
            applySession(res.data, stored)
            return
          }
        } catch {
          // fall through to sessionStorage
        }
      }

      if (stored) {
        if (!cancelled) {
          setRoom(stored)
          setMaxRounds(stored.meetings || 1)
        }
        return
      }

      if (!cancelled) router.push('/')
    }

    load()
    return () => { cancelled = true }
  }, [router, sessionId])

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight
  }, [messages])

  const markComplete = () => {
    setIsComplete(true)
    setIsDebating(false)
    setActiveAgent(undefined)
  }

  const runDebateRound = async () => {
    if (!room?.sessionId) {
      setError('No active session. Start again from the home page.')
      return
    }
    if (round >= maxRounds) {
      markComplete()
      return
    }

    setIsDebating(true)
    setError(null)

    try {
      const res = await runMeeting(room.sessionId)
      const payload = res?.data
      if (payload?.messages) {
        for (const m of payload.messages) {
          setActiveAgent(m.agent)
          await new Promise(r => setTimeout(r, 350))
          setMessages(prev => [...prev, mapApiMessage(m)])
        }
        setActiveAgent(undefined)
      }
      const nextRound = payload?.meeting || round + 1
      const total = payload?.total_meetings || maxRounds
      setRound(nextRound)
      setMaxRounds(total)
      if (payload?.status === 'completed' || nextRound >= total) {
        markComplete()
      } else {
        setIsDebating(false)
      }
    } catch (e) {
      const message = getErrorMessage(e)
      if (/all meetings completed/i.test(message)) {
        markComplete()
      } else {
        setError(message)
        setIsDebating(false)
      }
      setActiveAgent(undefined)
    }
  }

  const sendUserMessage = async () => {
    if (!userInput.trim() || sending || !room?.sessionId) return
    setSending(true)
    setError(null)
    const content = userInput.trim()
    setUserInput('')

    const optimistic: Message = {
      id: `user_${Date.now()}`,
      agent: room.userRole,
      role: 'You',
      content,
      timestamp: new Date().toLocaleTimeString(),
      isUser: true,
      round,
    }
    setMessages(prev => [...prev, optimistic])

    try {
      const res = await apiSendMessage(room.sessionId, content)
      const replies = res?.data?.replies || []
      for (const reply of replies) {
        setActiveAgent(reply.agent)
        await new Promise(r => setTimeout(r, 250))
        setMessages(prev => [...prev, mapApiMessage(reply)])
      }
      setActiveAgent(undefined)
    } catch (e) {
      setError(getErrorMessage(e, 'Could not send your message'))
    }
    setSending(false)
  }

  const handleInjectEvent = async () => {
    if (!eventText.trim() || !room?.sessionId) return
    try {
      await injectEvent(room.sessionId, eventText.trim())
      setEventNote(`Event queued for the next meeting: ${eventText.trim()}`)
      setEventText('')
      setShowEventInjector(false)
    } catch (e) {
      setError(getErrorMessage(e, 'Could not inject event'))
    }
  }

  const goToSummary = async () => {
    if (!room?.sessionId) return
    setGeneratingSummary(true)
    setError(null)
    try {
      const res = await generateSummary(room.sessionId)
      if (res?.data) {
        sessionStorage.setItem('mindtable_summary', JSON.stringify(res.data))
      }
      sessionStorage.setItem('mindtable_debate', JSON.stringify({
        ...room, messages, totalRounds: round, sessionId: room.sessionId,
      }))
      router.push(`/room/${room.sessionId}/summary`)
    } catch (e) {
      setError(getErrorMessage(e, 'Could not generate summary'))
      setGeneratingSummary(false)
    }
  }

  const agentColors = ['bg-blue-500', 'bg-emerald-500', 'bg-purple-500', 'bg-amber-500', 'bg-rose-500', 'bg-cyan-500', 'bg-pink-500', 'bg-indigo-500']

  if (!room) return null

  return (
    <div className="h-screen flex flex-col bg-black text-white">
      <nav className="h-12 border-b border-zinc-800/50 flex items-center px-6 flex-shrink-0 bg-zinc-950">
        <div className="font-mono font-bold text-sm tracking-[0.3em] cursor-pointer text-zinc-400 hover:text-white transition-colors" onClick={() => router.push('/')}>MT</div>

        <div className="w-px h-5 bg-zinc-800 mx-4" />

        <div className="flex items-center gap-1">
          {([
            { id: 'graph' as const, label: 'Relationships', icon: '◉' },
            { id: 'split' as const, label: 'Overview', icon: '⊞' },
            { id: 'chat' as const, label: 'Discussion', icon: '↝' },
          ]).map(tab => (
            <button
              key={tab.id}
              onClick={() => setViewMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-all relative ${
                viewMode === tab.id
                  ? 'text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <span className="font-mono mr-1 opacity-50">{tab.icon}</span>
              {tab.label}
              {viewMode === tab.id && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-4/5 h-px bg-orange-500" />
              )}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-3">
          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono ${
            isDebating ? 'bg-red-500/10 text-red-400 border border-red-500/20' :
            isComplete ? 'bg-green-500/10 text-green-400 border border-green-500/20' :
            'bg-zinc-800/50 text-zinc-500 border border-zinc-700/50'
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${isDebating ? 'bg-red-500 animate-pulse' : isComplete ? 'bg-green-500' : 'bg-zinc-600'}`} />
            {isDebating ? 'LIVE' : isComplete ? 'DONE' : 'IDLE'}
          </div>

          {room?.sessionMode && (
            <span className="text-xs font-mono text-orange-500/70 uppercase">{room.sessionMode}</span>
          )}

          <div className="flex items-center gap-1.5">
            <div className="flex gap-px">
              {Array.from({ length: maxRounds }, (_, i) => (
                <div
                  key={i}
                  className={`w-1.5 h-3 rounded-sm transition-colors ${
                    i < round ? 'bg-orange-500' : i === round && isDebating ? 'bg-orange-500/50 animate-pulse' : 'bg-zinc-800'
                  }`}
                />
              ))}
            </div>
            <span className="text-xs text-zinc-600 font-mono">{round}/{maxRounds}</span>
          </div>
        </div>
      </nav>

      {error && (
        <div className="px-6 py-2 bg-red-500/10 border-b border-red-500/20 text-sm text-red-400">{error}</div>
      )}

      <div className="flex-1 flex overflow-hidden">
        {(viewMode === 'graph' || viewMode === 'split') && (
          <div className={`border-r border-zinc-800 flex-shrink-0 ${viewMode === 'graph' ? 'flex-1' : 'w-[45%]'}`}>
            <LiveGraph
              agents={room?.agents || []}
              messages={messages}
              userRole={room?.userRole || 'User'}
              isLive={isDebating}
              currentMeeting={round}
              totalMeetings={maxRounds}
              activeAgent={activeAgent}
            />
          </div>
        )}

        {(viewMode === 'chat' || viewMode === 'split') && (
        <div className="flex-1 flex">
        <div className="w-56 border-r border-zinc-800 flex flex-col flex-shrink-0">
          <div className="p-4 border-b border-zinc-800">
            <h3 className="text-xs font-mono text-zinc-500 uppercase tracking-wider mb-2">Participants</h3>
            <div className="text-xs text-zinc-600">{(room.agents || []).length} in the room</div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <div className="flex items-center gap-2 p-2 bg-orange-500/10 border border-orange-500/30 rounded-lg">
              <div className="w-8 h-8 rounded-full bg-orange-500 flex items-center justify-center text-xs font-bold">You</div>
              <div>
                <div className="text-sm font-semibold">{room.userRole}</div>
                <div className="text-xs text-orange-400">You</div>
              </div>
            </div>
            {(room.agents || []).map((agent: Agent, i: number) => (
              <div key={i} className="flex items-center gap-2 p-2 rounded-lg hover:bg-zinc-900 transition-colors">
                <div className={`w-8 h-8 rounded-full ${agentColors[i % agentColors.length]} flex items-center justify-center text-xs font-bold text-white`}>
                  {agent.name[0]}
                </div>
                <div>
                  <div className="text-sm">{agent.name}</div>
                  <div className="text-xs text-zinc-500">{agent.role}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex-1 flex flex-col">
          <div className="px-6 py-3 bg-zinc-900 border-b border-zinc-800">
            <p className="text-xs text-zinc-500 font-mono uppercase">Topic</p>
            <p className="text-sm text-zinc-300">{room.topic?.slice(0, 150)}{room.topic?.length > 150 ? '...' : ''}</p>
          </div>

          <div ref={chatRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
            {messages.length === 0 && !isDebating && (
              <div className="text-center py-20">
                <p className="text-zinc-400 text-lg">Everyone is seated at the table</p>
                <p className="text-zinc-600 text-sm mt-2">
                  {room?.sessionMode === 'validate' ? 'Start the session to let your team challenge your decision' :
                   room?.sessionMode === 'brainstorm' ? 'Start the session to generate ideas with your team' :
                   room?.sessionMode === 'review' ? 'Start the session to get expert analysis from your team' :
                   room?.sessionMode === 'advise' ? 'Start the session to receive guidance from your team' :
                   'Start the session to hear from your team'}
                </p>
              </div>
            )}

            {messages.map((msg, i) => {
              const agentIdx = (room.agents || []).findIndex((a: Agent) => a.name === msg.agent)
              const color = msg.isUser ? 'bg-orange-500' : agentColors[agentIdx % agentColors.length] || 'bg-zinc-600'
              const showRoundDivider = i === 0 || messages[i - 1]?.round !== msg.round
              return (
                <div key={msg.id}>
                  {showRoundDivider && msg.round > 0 && (
                    <div className="flex items-center gap-3 my-4">
                      <div className="flex-1 h-px bg-zinc-800" />
                      <span className="text-xs text-zinc-600 font-mono">Meeting {msg.round}</span>
                      <div className="flex-1 h-px bg-zinc-800" />
                    </div>
                  )}
                  <div className={`flex gap-3 ${msg.isUser ? 'flex-row-reverse' : ''}`}>
                    <div className={`w-9 h-9 rounded-full ${color} flex items-center justify-center text-xs font-bold text-white flex-shrink-0`}>
                      {msg.isUser ? 'You' : msg.agent[0]}
                    </div>
                    <div className={`max-w-[70%] ${msg.isUser ? 'text-right' : ''}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-sm font-semibold">{msg.isUser ? 'You' : msg.agent}</span>
                        <span className="text-xs text-zinc-600">{msg.role}</span>
                        <span className="text-xs text-zinc-700">{msg.timestamp}</span>
                      </div>
                      <div className={`inline-block px-4 py-2 rounded-xl text-sm ${
                        msg.isUser ? 'bg-orange-500/20 text-orange-100' : 'bg-zinc-800 text-zinc-200'
                      }`}>
                        {msg.content}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}

            {isDebating && (
              <div className="flex items-center gap-2 text-zinc-500 text-sm">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-orange-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-2 h-2 bg-orange-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 bg-orange-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
                Agents are deliberating...
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-950">
            {eventNote && (
              <p className="text-xs text-amber-400 mb-2">{eventNote}</p>
            )}
            {showEventInjector && (
              <div className="flex gap-2 mb-3">
                <input
                  value={eventText}
                  onChange={e => setEventText(e.target.value)}
                  placeholder="External event — e.g. competitor launched, board delayed funding..."
                  className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500"
                />
                <button onClick={handleInjectEvent} disabled={!eventText.trim()} className="px-3 py-2 bg-amber-500/20 text-amber-400 rounded-lg text-sm disabled:opacity-40">
                  Queue event
                </button>
                <button onClick={() => setShowEventInjector(false)} className="px-3 py-2 text-zinc-500 text-sm">Cancel</button>
              </div>
            )}
            <div className="flex gap-3">
              {!isDebating && !isComplete && (
                <button
                  onClick={runDebateRound}
                  className="px-6 py-2 bg-orange-500 text-white rounded-lg font-semibold hover:bg-orange-600 transition-colors flex-shrink-0"
                >
                  {round === 0 ? `Start ${room?.sessionMode === 'validate' ? 'Validation' : room?.sessionMode === 'brainstorm' ? 'Brainstorm' : room?.sessionMode === 'review' ? 'Review' : room?.sessionMode === 'advise' ? 'Advisory' : 'Session'}` : `Next meeting (${round + 1}/${maxRounds})`}
                </button>
              )}
              {!isDebating && !isComplete && round > 0 && (
                <button
                  onClick={() => setShowEventInjector(v => !v)}
                  className="px-3 py-2 border border-zinc-700 text-zinc-400 rounded-lg text-sm hover:border-amber-500 hover:text-amber-400"
                >
                  Inject event
                </button>
              )}
              <input
                value={userInput}
                onChange={e => setUserInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendUserMessage()}
                placeholder={isDebating ? 'Wait for agents to finish...' : 'Interject, ask a question, or redirect the discussion...'}
                disabled={isDebating || sending}
                className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500 disabled:opacity-50"
              />
              <button
                onClick={sendUserMessage}
                disabled={!userInput.trim() || isDebating || sending}
                className="px-4 py-2 bg-zinc-800 text-white rounded-lg hover:bg-zinc-700 transition-colors disabled:opacity-30"
              >
                Send
              </button>
            </div>
            {(isComplete || round > 0) && (
              <button
                onClick={goToSummary}
                disabled={generatingSummary}
                className="w-full mt-3 py-3 bg-white text-black font-bold rounded-xl hover:bg-orange-500 hover:text-white transition-all disabled:opacity-60"
              >
                {generatingSummary ? 'Generating Summary...' : isComplete ? 'View Decision Summary' : 'End early & view summary'}
              </button>
            )}
          </div>
        </div>
        </div>
        )}
      </div>
    </div>
  )
}
