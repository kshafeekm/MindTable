'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { generateReport, generateSummary, getSession } from '@/lib/api/debate'
import { getErrorMessage } from '@/lib/api/client'
import ReactMarkdown from 'react-markdown'
import type { ApiMessage, RoomAgent } from '@/lib/types'

interface DebateState {
  sessionId?: string
  userRole?: string
  topic?: string
  sessionMode?: string
  duration?: string
  agents?: RoomAgent[]
  messages?: Array<{ round?: number; meeting?: number; agent: string; role: string; content: string }>
}

interface ActionItem {
  owner?: string
  action?: string
  deadline?: string
}

interface StanceShift {
  name: string
  role?: string
  initial?: string
  final?: string
  shift_reason?: string
}

interface SummaryState {
  title?: string
  consensus?: string
  dissent?: string
  key_insights?: string[]
  action_items?: ActionItem[]
  stance_evolution?: StanceShift[]
  risk_factors?: string[]
  recommendation?: string
  next_steps?: string
  meta?: {
    session_mode?: string
    topic?: string
    simulate_duration?: string
    meetings_held?: number
    total_meetings?: number
  }
  agents?: RoomAgent[]
  stats?: {
    total_rounds?: number
    total_messages?: number
    user_messages?: number
  }
}

interface ReportState {
  markdown?: string
}

function readSession<T>(key: string): T | null {
  if (typeof window === 'undefined') return null
  const raw = sessionStorage.getItem(key)
  return raw ? JSON.parse(raw) as T : null
}

export default function SummaryPage() {
  const params = useParams()
  const router = useRouter()
  const sessionId = params.roomId as string

  const [debate, setDebate] = useState<DebateState | null>(() => readSession<DebateState>('mindtable_debate'))
  const [summary, setSummary] = useState<SummaryState | null>(() => readSession<SummaryState>('mindtable_summary'))
  const [report, setReport] = useState<ReportState | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'summary' | 'report'>('summary')
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (debate && summary) return

    const sid = sessionId
    if (!sid || sid === 'active' || sid === 'new') {
      if (!debate) router.push('/')
      return
    }

    let cancelled = false
    ;(async () => {
      try {
        if (!debate) {
          const session = await getSession(sid)
          const data = session?.data
          if (!cancelled && data) {
            setDebate({
              sessionId: sid,
              userRole: data.config?.user_role,
              topic: data.config?.topic,
              sessionMode: data.config?.session_mode,
              duration: data.config?.simulate_duration,
              agents: data.agents || [],
              messages: (data.messages || []).map((m: ApiMessage) => ({
                round: m.round_num,
                meeting: m.meeting,
                agent: m.agent_name || m.agent || '',
                role: m.agent_role || m.role || '',
                content: m.content,
              })),
            })
          }
        }
        if (!summary) {
          const res = await generateSummary(sid)
          if (!cancelled && res?.data) {
            setSummary(res.data)
            sessionStorage.setItem('mindtable_summary', JSON.stringify(res.data))
          }
        }
      } catch (e) {
        if (!cancelled) {
          setLoadError(getErrorMessage(e, 'Could not load this session'))
          if (!debate) router.push('/')
        }
      }
    })()
    return () => { cancelled = true }
  }, [router, sessionId, debate, summary])

  const handleGenerateReport = async () => {
    setReportLoading(true)
    try {
      const sid = debate?.sessionId || sessionId
      const res = await generateReport(sid)
      if (res?.data) {
        setReport(res.data)
        setActiveTab('report')
      }
    } catch (e) { console.error(e) }
    setReportLoading(false)
  }

  const handleExportText = () => {
    const content = report?.markdown || ''
    const blob = new Blob([content], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'mindtable-report.md'
    a.click()
  }

  const handleExportTranscript = () => {
    const msgs = debate?.messages || []
    const text = msgs.map((m) => `[Meeting ${m.round || m.meeting}] ${m.agent} (${m.role}): ${m.content}`).join('\n\n')
    const blob = new Blob([text], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'mindtable-transcript.txt'
    a.click()
  }

  if (!debate && loadError) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <p className="text-red-400">{loadError}</p>
      </div>
    )
  }

  if (!debate) return null

  const meta = summary?.meta || {}
  const agents = summary?.agents || debate?.agents || []
  const stats = summary?.stats || {}

  const stanceColor: Record<string, string> = {
    Supportive: 'border-green-500/30 bg-green-500/5',
    Skeptical: 'border-red-500/30 bg-red-500/5',
    Neutral: 'border-zinc-500/30 bg-zinc-500/5',
    Cautious: 'border-yellow-500/30 bg-yellow-500/5',
    Analytical: 'border-blue-500/30 bg-blue-500/5',
    Aggressive: 'border-purple-500/30 bg-purple-500/5',
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <nav className="h-12 border-b border-zinc-800/50 flex items-center justify-between px-8 bg-zinc-950">
        <div className="font-mono font-bold text-sm tracking-[0.3em] text-zinc-400 cursor-pointer" onClick={() => router.push('/')}>MINDTABLE</div>
        <div className="flex items-center gap-3">
          {/* Tab switcher */}
          <div className="flex gap-1">
            <button onClick={() => setActiveTab('summary')} className={`px-3 py-1 text-xs rounded transition-all ${activeTab === 'summary' ? 'bg-orange-500/15 text-orange-400' : 'text-zinc-500 hover:text-zinc-300'}`}>Summary</button>
            <button onClick={() => report ? setActiveTab('report') : handleGenerateReport()} className={`px-3 py-1 text-xs rounded transition-all ${activeTab === 'report' ? 'bg-orange-500/15 text-orange-400' : 'text-zinc-500 hover:text-zinc-300'}`}>
              {reportLoading ? '⏳ Generating...' : report ? 'Full Report' : '📄 Generate Report'}
            </button>
          </div>
        </div>
      </nav>

      <div className="max-w-4xl mx-auto px-8 py-10">
        {/* Header */}
        <div className="mb-8">
          <p className="text-orange-500 font-mono text-xs mb-2 uppercase tracking-wider">
            {meta.session_mode || debate?.sessionMode || 'Session'} Complete
          </p>
          <h1 className="text-2xl font-bold mb-2">{summary?.title || 'Decision Summary'}</h1>
          <p className="text-sm text-zinc-500">{meta.topic || debate?.topic}</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-5 gap-3 mb-8">
          {[
            { label: 'Duration', value: meta.simulate_duration || debate?.duration || '-' },
            { label: 'Meetings', value: `${meta.meetings_held || stats.total_rounds || 0}/${meta.total_meetings || '-'}` },
            { label: 'Participants', value: agents.length },
            { label: 'Messages', value: stats.total_messages || debate?.messages?.length || 0 },
            { label: 'Your Inputs', value: stats.user_messages || 0 },
          ].map(s => (
            <div key={s.label} className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 text-center">
              <div className="text-lg font-bold text-orange-500">{s.value}</div>
              <div className="text-xs text-zinc-600">{s.label}</div>
            </div>
          ))}
        </div>

        {/* ═══ SUMMARY TAB ═══ */}
        {activeTab === 'summary' && summary && (
          <div className="space-y-5">
            {summary.consensus && (
              <div className="bg-green-500/5 border border-green-500/20 rounded-lg p-4">
                <h3 className="text-xs font-mono text-green-400 uppercase mb-1.5">✅ Consensus</h3>
                <p className="text-sm text-zinc-300">{summary.consensus}</p>
              </div>
            )}

            {summary.dissent && (
              <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-4">
                <h3 className="text-xs font-mono text-red-400 uppercase mb-1.5">⚠️ Dissent</h3>
                <p className="text-sm text-zinc-300">{summary.dissent}</p>
              </div>
            )}

            {!!summary.key_insights?.length && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
                <h3 className="text-xs font-mono text-zinc-500 uppercase mb-2">💡 Key Insights</h3>
                <ul className="space-y-1.5">
                  {summary.key_insights.map((ins: string, i: number) => (
                    <li key={i} className="flex gap-2 text-sm text-zinc-300"><span className="text-orange-500">•</span>{ins}</li>
                  ))}
                </ul>
              </div>
            )}

            {!!summary.action_items?.length && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
                <h3 className="text-xs font-mono text-zinc-500 uppercase mb-2">📋 Action Items</h3>
                <div className="space-y-2">
                  {summary.action_items.map((item, i) => (
                    <div key={i} className="flex items-start gap-2 bg-zinc-800/50 rounded p-2.5">
                      <span className="text-xs bg-orange-500/20 text-orange-400 px-2 py-0.5 rounded flex-shrink-0">{item.owner || 'TBD'}</span>
                      <span className="text-sm text-zinc-300 flex-1">{item.action}</span>
                      {item.deadline && <span className="text-xs text-zinc-600">{item.deadline}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!!summary.stance_evolution?.length && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
                <h3 className="text-xs font-mono text-zinc-500 uppercase mb-2">📊 Stance Evolution</h3>
                <div className="space-y-2">
                  {summary.stance_evolution.map((s, i) => (
                    <div key={i} className={`border rounded-lg p-3 ${stanceColor[s.final || 'Neutral'] || stanceColor.Neutral}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold text-sm">{s.name}</span>
                        <span className="text-xs text-zinc-500">{s.role}</span>
                      </div>
                      <div className="text-xs text-zinc-400">
                        {s.initial} → <span className="text-white font-medium">{s.final}</span>
                        {s.shift_reason && <span className="text-zinc-500 ml-1">({s.shift_reason})</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!!summary.risk_factors?.length && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
                <h3 className="text-xs font-mono text-zinc-500 uppercase mb-2">🚨 Risks</h3>
                <ul className="space-y-1.5">
                  {summary.risk_factors.map((r: string, i: number) => (
                    <li key={i} className="flex gap-2 text-sm text-zinc-300"><span className="text-red-400">⚡</span>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.recommendation && (
              <div className="bg-orange-500/5 border border-orange-500/20 rounded-lg p-4">
                <h3 className="text-xs font-mono text-orange-400 uppercase mb-1.5">🎯 Recommendation</h3>
                <p className="text-sm text-zinc-200 font-medium">{summary.recommendation}</p>
              </div>
            )}

            {summary.next_steps && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
                <h3 className="text-xs font-mono text-zinc-500 uppercase mb-1.5">➡️ Next Steps</h3>
                <p className="text-sm text-zinc-300">{summary.next_steps}</p>
              </div>
            )}
          </div>
        )}

        {/* ═══ REPORT TAB ═══ */}
        {activeTab === 'report' && report && (
          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-8">
            <div className="prose prose-invert prose-sm max-w-none prose-headings:text-orange-400 prose-strong:text-white prose-a:text-orange-400">
              <ReactMarkdown>{report.markdown}</ReactMarkdown>
            </div>
          </div>
        )}

        {activeTab === 'report' && !report && !reportLoading && (
          <div className="text-center py-20">
            <p className="text-zinc-500 mb-4">No report generated yet</p>
            <button onClick={handleGenerateReport} className="px-6 py-2 bg-orange-500 text-white rounded-lg text-sm hover:bg-orange-600">
              📄 Generate Full Report
            </button>
          </div>
        )}

        {reportLoading && (
          <div className="text-center py-20">
            <div className="inline-block w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mb-4" />
            <p className="text-zinc-500">Generating comprehensive report...</p>
          </div>
        )}

        {/* Actions */}
        <div className="mt-10 space-y-3">
          {!report && (
            <button onClick={handleGenerateReport} disabled={reportLoading}
              className="w-full py-3 bg-zinc-900 border border-zinc-700 rounded-xl text-left px-5 hover:border-orange-500 transition-all">
              <div className="flex items-center justify-between">
                <div><div className="font-medium text-sm">📄 Generate Full Report</div><div className="text-xs text-zinc-600 mt-0.5">Comprehensive markdown report with all findings</div></div>
                <span className="text-zinc-600">→</span>
              </div>
            </button>
          )}

          {report && (
            <div className="flex gap-3">
              <button onClick={handleExportText} className="flex-1 py-3 bg-zinc-900 border border-zinc-700 rounded-xl px-5 hover:border-orange-500 transition-all text-sm">
                📥 Download Report (.md)
              </button>
              <button onClick={handleExportTranscript} className="flex-1 py-3 bg-zinc-900 border border-zinc-700 rounded-xl px-5 hover:border-orange-500 transition-all text-sm">
                💬 Download Transcript (.txt)
              </button>
            </div>
          )}

          <button onClick={() => router.push('/')} className="w-full py-3 text-zinc-600 hover:text-white transition-colors text-sm">
            ← Start New Session
          </button>
        </div>
      </div>
    </div>
  )
}
