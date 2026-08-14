'use client'

import { useState, useEffect, useCallback } from 'react'
import { prepareSimulation, getPrepareStatus, getProfiles, getConfig } from '@/lib/api/simulation'

interface AgentProfile {
  username: string
  real_name: string
  profession: string
  bio: string
  interested_topics: string[]
}

interface Props {
  simulationId: string
  graphId: string
  projectId: string
  simulationRequirement: string
  documentText: string
  entityTypes: string[]
  onStartSimulation: (simulationId: string) => void
  onAddLog: (msg: string) => void
}

export default function Step2EnvSetup({ simulationId, graphId, projectId, simulationRequirement, documentText, entityTypes, onStartSimulation, onAddLog }: Props) {
  const [phase, setPhase] = useState(0) // 0: init, 1: profiles, 2: config, 3: ready
  const [profiles, setProfiles] = useState<AgentProfile[]>([])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [config, setConfig] = useState<any>(null)
  const [prepareTaskId, setPrepareTaskId] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const startPreparation = useCallback(async () => {
    try {
      onAddLog('Starting simulation preparation...')
      setPhase(1)
      const res: any = await prepareSimulation(simulationId, {
        simulation_requirement: simulationRequirement,
        document_text: documentText,
        defined_entity_types: entityTypes,
        use_llm_for_profiles: true,
      })
      const taskId = res?.data?.task_id || res?.task_id
      if (taskId) {
        setPrepareTaskId(taskId)
        onAddLog(`Preparation task started: ${taskId}`)
      }
    } catch (e: unknown) {
      setError(String(e))
      onAddLog(`Preparation failed: ${String(e)}`)
    }
  }, [simulationId, simulationRequirement, documentText, entityTypes, onAddLog])

  // Poll preparation status
  useEffect(() => {
    if (!prepareTaskId) return
    const poll = async () => {
      try {
        const res: any = await getPrepareStatus(prepareTaskId)
        const d = res?.data || res
        if (d) {
          setProgress(d.progress || 0)
          if (d.status === 'completed') {
            setPhase(3)
            onAddLog('Preparation completed')
            setPrepareTaskId(null)
            // Fetch profiles and config
            const [profRes, confRes]: any[] = await Promise.all([
              getProfiles(simulationId),
              getConfig(simulationId)
            ])
            if (profRes?.profiles) setProfiles(profRes.profiles)
            else if (profRes?.data) setProfiles(profRes.data)
            if (confRes?.data) setConfig(confRes.data)
            else if (confRes) setConfig(confRes)
          } else if (d.status === 'failed') {
            setError(d.error || 'Preparation failed')
            setPrepareTaskId(null)
          }
        }
      } catch {}
    }
    const timer = setInterval(poll, 2000)
    return () => clearInterval(timer)
  }, [prepareTaskId, simulationId, onAddLog])

  useEffect(() => {
    if (simulationId && phase === 0) startPreparation()
  }, [simulationId, phase, startPreparation])

  const topicColors = ['bg-orange-100 text-orange-700', 'bg-blue-100 text-blue-700', 'bg-green-100 text-green-700', 'bg-purple-100 text-purple-700']

  return (
    <div className="p-6 space-y-6">
      {/* Progress Steps */}
      <div className="flex items-center gap-4 mb-6">
        {['Instance Init', 'Generate Agent Profiles', 'Simulation Config'].map((step, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
              phase > i + 1 ? 'bg-green-500 text-white' : phase === i + 1 ? 'bg-orange-500 text-white animate-pulse' : 'bg-gray-200 text-gray-500'
            }`}>{phase > i + 1 ? '✓' : `0${i + 1}`}</div>
            <span className={`text-sm ${phase >= i + 1 ? 'text-black font-medium' : 'text-gray-400'}`}>{step}</span>
            {i < 2 && <div className="w-8 h-px bg-gray-300" />}
          </div>
        ))}
      </div>

      {/* Progress Bar */}
      {phase > 0 && phase < 3 && (
        <div className="w-full bg-gray-200 rounded-full h-2">
          <div className="bg-orange-500 h-2 rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
        </div>
      )}

      {error && <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}

      {/* Agent Profiles */}
      {profiles.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-500 mb-3 uppercase">Generated Agent Profiles</h3>
          <div className="flex items-center gap-6 mb-4 text-sm">
            <div><span className="text-2xl font-bold">{profiles.length}</span><br /><span className="text-gray-500">Current Agents</span></div>
            <div><span className="text-2xl font-bold">{profiles.length}</span><br /><span className="text-gray-500">Expected Total</span></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {profiles.map((p, i) => (
              <div key={i} className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold">
                    {p.real_name?.[0] || p.username?.[0] || '?'}
                  </div>
                  <div>
                    <div className="font-semibold text-sm">{p.real_name || p.username}</div>
                    <div className="text-xs text-gray-400">@{p.username}</div>
                  </div>
                </div>
                <div className="text-xs text-orange-600 bg-orange-50 inline-block px-2 py-0.5 rounded mb-2">{p.profession}</div>
                <p className="text-xs text-gray-600 line-clamp-2 mb-2">{p.bio}</p>
                <div className="flex flex-wrap gap-1">
                  {(p.interested_topics || []).slice(0, 3).map((t, j) => (
                    <span key={j} className={`text-xs px-2 py-0.5 rounded ${topicColors[j % topicColors.length]}`}>{t}</span>
                  ))}
                  {(p.interested_topics || []).length > 3 && <span className="text-xs text-gray-400">+{p.interested_topics.length - 3}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Simulation Config */}
      {config && (
        <div className="border border-gray-200 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-gray-500 mb-3 uppercase">Simulation Configuration</h3>
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div><span className="text-gray-500">Total Hours</span><br /><span className="font-bold">{config.time_config && (config.time_config.total_simulation_hours as string) || '-'}</span></div>
            <div><span className="text-gray-500">Min/Round</span><br /><span className="font-bold">{config.time_config && (config.time_config.minutes_per_round as string) || '-'}</span></div>
            <div><span className="text-gray-500">Total Rounds</span><br /><span className="font-bold">{config.total_rounds as string || '-'}</span></div>
          </div>
        </div>
      )}

      {/* Start Button */}
      {phase === 3 && (
        <button
          onClick={() => onStartSimulation(simulationId)}
          className="w-full py-3 bg-black text-white font-bold rounded-lg hover:bg-orange-500 transition-colors"
        >
          Start Simulation →
        </button>
      )}
    </div>
  )
}
