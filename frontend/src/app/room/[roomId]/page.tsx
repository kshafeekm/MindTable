'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { suggestAgents, createSession, getModels } from '@/lib/api/debate'
import { getErrorMessage } from '@/lib/api/client'
import { ENVIRONMENTS } from '@/lib/schedule'
import type { SetupData } from '@/lib/types'

interface Agent {
  id: string
  name: string
  role: string
  stance: string
  reason: string
  personality: string
  selected: boolean
  knowledgeBase: string
  modelId: string
}

interface ModelOption {
  id: string
  label: string
  provider: string
  available: boolean
}

interface SuggestedAgent {
  name?: string
  role?: string
  stance?: string
  reason?: string
  personality?: string
}

export default function RoomConfigPage() {
  const router = useRouter()

  const [setup, setSetup] = useState<SetupData | null>(null)
  const [agents, setAgents] = useState<Agent[]>([])
  const [models, setModels] = useState<ModelOption[]>([])
  const [loading, setLoading] = useState(true)
  const [showAddForm, setShowAddForm] = useState(false)
  const [newAgent, setNewAgent] = useState({ name: '', role: '', knowledgeBase: '', personality: '' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getModels()
      .then(res => { if (res?.data) setModels(res.data) })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const raw = sessionStorage.getItem('mindtable_setup')
    if (raw) {
      const data = JSON.parse(raw) as SetupData
      if (!data.environment) data.environment = 'boardroom'
      setSetup(data)
      generateSuggestions(data)
    } else {
      router.push('/')
    }
  }, [router])

  const generateSuggestions = async (data: SetupData) => {
    setLoading(true)
    setError(null)
    try {
      const res = await suggestAgents({
        user_role: data.userRole,
        environment: data.environment || 'boardroom',
        session_mode: data.sessionMode || 'debate',
        topic: data.topic,
        available_roles: data.suggestedRoles || [],
        documents: data.documents || '',
      })
      const suggested: Agent[] = (res?.data || []).map((a: SuggestedAgent, i: number) => ({
        id: `agent_${i}`,
        name: a.name || `Agent ${i + 1}`,
        role: a.role || 'Participant',
        stance: a.stance || 'Neutral',
        reason: a.reason || '',
        personality: a.personality || '',
        selected: true,
        knowledgeBase: '',
        modelId: 'default',
      }))
      setAgents(suggested)
    } catch (e) {
      setError(getErrorMessage(e, 'Could not suggest participants. Add people manually or retry.'))
      setAgents([])
    }
    setLoading(false)
  }

  const toggleAgent = (id: string) => {
    setAgents(prev => prev.map(a => a.id === id ? { ...a, selected: !a.selected } : a))
  }

  const removeAgent = (id: string) => {
    setAgents(prev => prev.filter(a => a.id !== id))
  }

  const addCustomAgent = () => {
    if (!newAgent.name || !newAgent.role) return
    const agent: Agent = {
      id: `custom_${Date.now()}`,
      name: newAgent.name,
      role: newAgent.role,
      stance: 'Neutral',
      reason: 'Custom participant added by user',
      personality: newAgent.personality,
      selected: true,
      knowledgeBase: newAgent.knowledgeBase,
      modelId: 'default',
    }
    setAgents(prev => [...prev, agent])
    setNewAgent({ name: '', role: '', knowledgeBase: '', personality: '' })
    setShowAddForm(false)
  }

  const updateKnowledgeBase = (id: string, kb: string) => {
    setAgents(prev => prev.map(a => a.id === id ? { ...a, knowledgeBase: kb } : a))
  }

  const updateAgentModel = (id: string, modelId: string) => {
    setAgents(prev => prev.map(a => a.id === id ? { ...a, modelId } : a))
  }

  const selectedAgents = agents.filter(a => a.selected)

  const [launching, setLaunching] = useState(false)

  const startDebate = async () => {
    if (!setup) return
    setLaunching(true)
    setError(null)
    try {
      const res = await createSession({
        user_role: setup.userRole,
        environment: setup.environment || 'boardroom',
        session_mode: setup.sessionMode || 'debate',
        topic: setup.topic,
        documents: setup.documents || '',
        schedule: {
          duration: setup.duration || '1 month',
          frequency: setup.frequency || 'Weekly',
        },
        agents: selectedAgents.map(a => ({
          name: a.name,
          role: a.role,
          stance: a.stance,
          personality: a.personality,
          knowledgeBase: a.knowledgeBase,
          model_id: a.modelId || 'default',
        })),
      })
      const sessionId = res?.data?.session_id
      const totalMeetings = res?.data?.total_meetings || setup.meetings
      if (!sessionId) throw new Error('Session was not created')
      sessionStorage.setItem('mindtable_room', JSON.stringify({
        ...setup,
        sessionId,
        meetings: totalMeetings,
        agents: selectedAgents,
      }))
      router.push(`/room/${sessionId}/debate`)
    } catch (e) {
      setError(getErrorMessage(e, 'Could not start the session. Check that the backend is running and LLM_API_KEY is set.'))
    }
    setLaunching(false)
  }

  const stanceColors: Record<string, string> = {
    Supportive: 'bg-green-500/20 text-green-400',
    Skeptical: 'bg-red-500/20 text-red-400',
    Neutral: 'bg-zinc-500/20 text-zinc-400',
    Cautious: 'bg-yellow-500/20 text-yellow-400',
    Analytical: 'bg-blue-500/20 text-blue-400',
    Aggressive: 'bg-purple-500/20 text-purple-400',
  }

  if (!setup) return null

  const envMeta = ENVIRONMENTS.find(e => e.id === setup.environment)

  return (
    <div className="min-h-screen bg-black text-white">
      <nav className="h-14 border-b border-zinc-800 flex items-center justify-between px-8">
        <div className="font-mono font-bold text-lg tracking-[0.3em] cursor-pointer" onClick={() => router.push('/')}>MINDTABLE</div>
        <div className="flex items-center gap-4">
          <span className="text-xs text-zinc-500">Step 2/3</span>
          <span className="text-sm font-medium">Configure Room</span>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto px-8 py-8">
        <div className="flex items-center gap-4 bg-zinc-900 border border-zinc-800 rounded-lg px-5 py-3 mb-8">
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500 uppercase">You:</span>
            <span className="text-sm font-semibold text-orange-500">{setup.userRole}</span>
          </div>
          <div className="w-px h-4 bg-zinc-700" />
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500 uppercase">Env:</span>
            <span className="text-sm">{envMeta?.icon} {envMeta?.label || setup.environment}</span>
          </div>
          <div className="w-px h-4 bg-zinc-700" />
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500 uppercase">Meetings:</span>
            <span className="text-sm">{setup.meetings}</span>
          </div>
          <div className="w-px h-4 bg-zinc-700" />
          <div className="flex-1 truncate">
            <span className="text-xs text-zinc-500 uppercase">Topic: </span>
            <span className="text-sm text-zinc-300">{setup.topic}</span>
          </div>
        </div>

        {(setup.fileNames?.length ?? 0) > 0 && (
          <p className="text-xs text-zinc-500 mb-6">
            Using {setup.fileNames?.length} document{setup.fileNames?.length === 1 ? '' : 's'}: {setup.fileNames?.join(', ')}
          </p>
        )}

        {error && (
          <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-3 mb-6">{error}</p>
        )}

        {loading && (
          <div className="text-center py-20">
            <div className="inline-block w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mb-4" />
            <p className="text-zinc-400">AI is analyzing your topic and suggesting participants...</p>
          </div>
        )}

        {!loading && (
          <>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-bold">Who&apos;s in the Room?</h2>
                <p className="text-sm text-zinc-500 mt-1">
                  {selectedAgents.length} participant{selectedAgents.length !== 1 ? 's' : ''} selected
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => generateSuggestions(setup)}
                  className="px-4 py-2 border border-zinc-700 rounded-lg text-sm text-zinc-400 hover:border-zinc-500 hover:text-white transition-colors"
                >
                  Re-suggest
                </button>
                <button
                  onClick={() => setShowAddForm(true)}
                  className="px-4 py-2 bg-zinc-800 rounded-lg text-sm hover:bg-zinc-700 transition-colors"
                >
                  + Add Agent
                </button>
              </div>
            </div>

            {showAddForm && (
              <div className="bg-zinc-900 border border-orange-500/30 rounded-xl p-5 mb-6">
                <h3 className="text-sm font-mono text-orange-500 mb-4 uppercase">Add Custom Agent</h3>
                <div className="grid grid-cols-2 gap-4 mb-4">
                  <input
                    value={newAgent.name}
                    onChange={e => setNewAgent(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Agent name (e.g., John Smith)"
                    className="bg-black border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500"
                  />
                  <input
                    value={newAgent.role}
                    onChange={e => setNewAgent(prev => ({ ...prev, role: e.target.value }))}
                    placeholder="Role (e.g., VP Engineering)"
                    className="bg-black border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <input
                  value={newAgent.personality}
                  onChange={e => setNewAgent(prev => ({ ...prev, personality: e.target.value }))}
                  placeholder="Personality (optional) — e.g., data-driven, risk-averse"
                  className="w-full bg-black border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500 mb-4"
                />
                <textarea
                  value={newAgent.knowledgeBase}
                  onChange={e => setNewAgent(prev => ({ ...prev, knowledgeBase: e.target.value }))}
                  placeholder="Knowledge base (optional) — paste relevant context, data, or expertise this agent should have..."
                  rows={3}
                  className="w-full bg-black border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500 resize-none mb-4"
                />
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setShowAddForm(false)} className="px-4 py-2 text-sm text-zinc-500 hover:text-white">Cancel</button>
                  <button
                    onClick={addCustomAgent}
                    disabled={!newAgent.name || !newAgent.role}
                    className="px-4 py-2 bg-orange-500 text-white text-sm rounded-lg hover:bg-orange-600 disabled:bg-zinc-700 disabled:text-zinc-500"
                  >
                    Add to Room
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 mb-8">
              {agents.map(agent => (
                <div
                  key={agent.id}
                  className={`border rounded-xl p-5 transition-all ${
                    agent.selected
                      ? 'border-zinc-700 bg-zinc-900'
                      : 'border-zinc-800 bg-zinc-950 opacity-50'
                  }`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={agent.selected}
                        onChange={() => toggleAgent(agent.id)}
                        className="w-4 h-4 accent-orange-500"
                      />
                      <div>
                        <div className="font-semibold">{agent.name}</div>
                        <div className="text-xs text-orange-500">{agent.role}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs px-2 py-0.5 rounded ${stanceColors[agent.stance] || stanceColors.Neutral}`}>
                        {agent.stance}
                      </span>
                      <button onClick={() => removeAgent(agent.id)} className="text-zinc-600 hover:text-red-400 text-sm">✕</button>
                    </div>
                  </div>
                  <p className="text-xs text-zinc-500 mb-3">{agent.reason}</p>
                  {agent.personality && (
                    <p className="text-xs text-zinc-600 mb-3 italic">{agent.personality}</p>
                  )}

                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs text-zinc-600">Model</span>
                    <select
                      value={agent.modelId || 'default'}
                      onChange={e => updateAgentModel(agent.id, e.target.value)}
                      className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-300 focus:outline-none focus:border-orange-500 appearance-none cursor-pointer"
                    >
                      <option value="default">Default (from .env)</option>
                      {models.filter(m => m.available).map(m => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                      <optgroup label="Not Configured">
                        {models.filter(m => !m.available && m.id !== 'default').map(m => (
                          <option key={m.id} value={m.id} disabled>{m.label} (no API key)</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  <details className="group">
                    <summary className="text-xs text-zinc-600 cursor-pointer hover:text-zinc-400 flex items-center gap-1">
                      <span>Knowledge Base</span>
                      <span className={agent.knowledgeBase ? 'text-green-500' : ''}>{agent.knowledgeBase ? '(has context)' : '(empty)'}</span>
                    </summary>
                    <textarea
                      value={agent.knowledgeBase}
                      onChange={e => updateKnowledgeBase(agent.id, e.target.value)}
                      placeholder="Paste relevant context, data, or documents for this agent..."
                      rows={3}
                      className="w-full mt-2 bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-700 focus:outline-none focus:border-orange-500 resize-none"
                    />
                  </details>
                </div>
              ))}
            </div>

            <button
              onClick={startDebate}
              disabled={selectedAgents.length < 2 || launching}
              className="w-full py-4 bg-white text-black font-bold text-lg rounded-xl hover:bg-orange-500 hover:text-white transition-all disabled:bg-zinc-800 disabled:text-zinc-600 disabled:cursor-not-allowed"
            >
              {launching ? 'Creating session...' : `Start Session with ${selectedAgents.length} Participants`}
            </button>
            {selectedAgents.length < 2 && (
              <p className="text-center text-xs text-zinc-600 mt-2">Select at least 2 participants to start</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
