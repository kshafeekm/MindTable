'use client'

import { useParams, useRouter } from 'next/navigation'
import { useState, useEffect } from 'react'
import { getReport } from '@/lib/api/report'
import { getProfiles } from '@/lib/api/simulation'
import Step5Interaction from '@/components/step5-interaction'
import ReactMarkdown from 'react-markdown'

export default function InteractionPage() {
  const params = useParams()
  const router = useRouter()
  const reportId = params.reportId as string

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [report, setReport] = useState<any>(null)
  const [agents, setAgents] = useState<Array<{ username: string; real_name: string; profession: string; bio: string }>>([])
  const [viewMode, setViewMode] = useState<'split' | 'workbench'>('split')

  useEffect(() => {
    const load = async () => {
      try {
        const res = await getReport(reportId)
        if (res?.data) {
          setReport(res.data)
          // Load agent profiles
          const simId = (res.data as any).simulation_id as string
          if (simId) {
            const profRes = await getProfiles(simId) as any
            if (profRes?.profiles) setAgents(profRes.profiles)
            else if (profRes?.data) setAgents(profRes.data)
          }
        }
      } catch {}
    }
    load()
  }, [reportId])

  return (
    <div className="h-screen flex flex-col bg-white">
      {/* Header */}
      <header className="h-14 border-b border-gray-200 flex items-center justify-between px-6 bg-black text-white">
        <div className="font-mono font-bold text-lg tracking-widest cursor-pointer" onClick={() => router.push('/')}>MINDTABLE</div>
        <div className="flex items-center gap-4">
          <div className="flex bg-gray-800 rounded-lg p-0.5">
            {(['split', 'workbench'] as const).map(m => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                className={`px-3 py-1 text-xs rounded transition-colors ${viewMode === m ? 'bg-white text-black' : 'text-gray-400 hover:text-white'}`}
              >
                {m === 'split' ? 'Split' : 'Workbench'}
              </button>
            ))}
          </div>
          <span className="text-sm text-gray-400">Step 5/5</span>
          <span className="font-medium">Deep Interaction</span>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Report Panel */}
        {viewMode === 'split' && (
          <div className="w-1/2 border-r border-gray-200 overflow-y-auto p-6">
            {report ? (
              <div>
                <h1 className="text-2xl font-bold mb-2">{(report.outline as Record<string, unknown>)?.title as string || 'Report'}</h1>
                <p className="text-gray-500 text-sm mb-6 italic">{(report.outline as Record<string, unknown>)?.summary as string}</p>
                <div className="prose prose-sm max-w-none">
                  <ReactMarkdown>{report.markdown_content as string || ''}</ReactMarkdown>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center h-full text-gray-400">Loading report...</div>
            )}
          </div>
        )}

        {/* Interaction Panel */}
        <div className={viewMode === 'split' ? 'w-1/2' : 'w-full'}>
          <Step5Interaction
            reportId={reportId}
            simulationId={report?.simulation_id as string || ''}
            graphId={report?.graph_id as string || ''}
            agents={agents}
          />
        </div>
      </div>
    </div>
  )
}
