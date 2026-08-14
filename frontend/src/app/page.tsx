'use client'

import { useState, useRef, ChangeEvent, DragEvent } from 'react'
import { useRouter } from 'next/navigation'
import { parseDocuments } from '@/lib/api/debate'
import { getErrorMessage } from '@/lib/api/client'
import {
  SESSION_MODES,
  ENVIRONMENTS,
  DURATIONS,
  FREQUENCIES,
  calcMeetings,
  estimateMinutes,
} from '@/lib/schedule'

export default function HomePage() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [userRole, setUserRole] = useState('')
  const [topic, setTopic] = useState('')
  const [sessionMode, setSessionMode] = useState('validate')
  const [environment, setEnvironment] = useState('boardroom')
  const [files, setFiles] = useState<File[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [duration, setDuration] = useState('1 month')
  const [frequency, setFrequency] = useState('Weekly')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const meetings = calcMeetings(duration, frequency)
  const estMinutes = estimateMinutes(meetings)
  const canSubmit = userRole.trim() && topic.trim()

  const handleFiles = (newFiles: FileList | File[]) => {
    const valid = Array.from(newFiles).filter(f => {
      const ext = f.name.split('.').pop()?.toLowerCase()
      return ['pdf', 'md', 'txt', 'markdown'].includes(ext || '')
    })
    setFiles(prev => [...prev, ...valid])
  }

  const handleDrop = (e: DragEvent) => {
    e.preventDefault(); setIsDragging(false)
    if (e.dataTransfer.files) handleFiles(e.dataTransfer.files)
  }

  const handleSubmit = async () => {
    if (!canSubmit || loading) return
    setLoading(true)
    setError(null)

    let documents = ''
    let fileNames = files.map(f => f.name)
    try {
      if (files.length > 0) {
        const parsed = await parseDocuments(files)
        documents = parsed?.data?.text || ''
        fileNames = parsed?.data?.filenames || fileNames
      }
      sessionStorage.setItem('mindtable_setup', JSON.stringify({
        userRole: userRole.trim(),
        topic: topic.trim(),
        sessionMode,
        environment,
        duration,
        frequency,
        meetings,
        documents,
        fileNames,
      }))
      router.push('/room/new')
    } catch (e) {
      setError(getErrorMessage(e, 'Could not read the uploaded documents. Try again or continue without files.'))
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <nav className="h-12 border-b border-zinc-800/50 flex items-center justify-between px-8 bg-zinc-950">
        <div className="font-mono font-bold text-sm tracking-[0.3em] text-zinc-400">MINDTABLE</div>
        <div className="text-xs text-zinc-600 font-mono">Where AI minds meet to decide</div>
      </nav>

      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="mb-10">
          <h1 className="text-3xl font-bold mb-2">
            What decision do you need help with?
          </h1>
          <p className="text-zinc-500 text-sm">
            Describe your situation. Upload supporting documents. AI will set up the right people at the table.
          </p>
        </div>

        <div className="space-y-6">
          <div>
            <label className="block text-xs font-mono text-zinc-500 mb-2 uppercase tracking-wider">I am a</label>
            <input
              value={userRole}
              onChange={e => setUserRole(e.target.value)}
              placeholder="CEO of a SaaS company, Prime Minister, Lead Investor..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-3 text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-mono text-zinc-500 mb-2 uppercase tracking-wider">What&apos;s this about?</label>
            <textarea
              value={topic}
              onChange={e => setTopic(e.target.value)}
              placeholder="Should we invest $500K in rebuilding our analytics dashboard with AI features? Our competitor launched similar last month and we're losing 3 enterprise deals per quarter..."
              rows={4}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-3 text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500 text-sm resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-mono text-zinc-500 mb-2 uppercase tracking-wider">Room</label>
            <div className="flex flex-wrap gap-2">
              {ENVIRONMENTS.map(env => (
                <button
                  key={env.id}
                  onClick={() => setEnvironment(env.id)}
                  className={`px-3 py-2 rounded-lg text-xs transition-all ${
                    environment === env.id
                      ? 'bg-orange-500/15 border border-orange-500/50 text-orange-400'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-500 hover:border-zinc-600'
                  }`}
                >
                  <span className="mr-1">{env.icon}</span>
                  {env.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono text-zinc-500 mb-2 uppercase tracking-wider">What do you need?</label>
            <div className="flex gap-2">
              {SESSION_MODES.map(m => (
                <button
                  key={m.id}
                  onClick={() => setSessionMode(m.id)}
                  className={`flex-1 py-2.5 px-2 rounded-lg text-center transition-all text-xs ${
                    sessionMode === m.id
                      ? 'bg-orange-500/15 border border-orange-500/50 text-orange-400'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-500 hover:border-zinc-600'
                  }`}
                >
                  <div className="text-base mb-0.5">{m.icon}</div>
                  <div className="font-medium">{m.label}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono text-zinc-500 mb-2 uppercase tracking-wider">
              Supporting material <span className="text-zinc-700">(optional — AI extracts names & context)</span>
            </label>
            <div
              onDragOver={e => { e.preventDefault(); setIsDragging(true) }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-lg p-4 text-center cursor-pointer transition-all ${
                isDragging ? 'border-orange-500 bg-orange-500/5' : 'border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <input ref={fileInputRef} type="file" multiple accept=".pdf,.md,.txt,.markdown" onChange={(e: ChangeEvent<HTMLInputElement>) => e.target.files && handleFiles(e.target.files)} className="hidden" />
              <p className="text-zinc-500 text-xs">Drop files or click to browse · PDF, MD, TXT</p>
            </div>
            {files.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <div key={i} className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 rounded px-2 py-1">
                    <span className="text-xs text-orange-500">{f.name.split('.').pop()?.toUpperCase()}</span>
                    <span className="text-xs text-zinc-400">{f.name}</span>
                    <button onClick={(e) => { e.stopPropagation(); setFiles(prev => prev.filter((_, idx) => idx !== i)) }} className="text-zinc-600 hover:text-red-400 text-xs ml-1">✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
            <label className="block text-xs font-mono text-zinc-500 mb-3 uppercase tracking-wider">Simulate how much real time?</label>
            <div className="flex gap-4 mb-3">
              <div className="flex-1">
                <p className="text-xs text-zinc-600 mb-1.5">Duration</p>
                <div className="flex flex-wrap gap-1.5">
                  {DURATIONS.map(d => (
                    <button key={d} onClick={() => setDuration(d)}
                      className={`px-2.5 py-1 rounded text-xs transition-all ${duration === d ? 'bg-orange-500/15 text-orange-400 border border-orange-500/50' : 'bg-zinc-800 text-zinc-500 border border-zinc-700 hover:border-zinc-500'}`}
                    >{d}</button>
                  ))}
                </div>
              </div>
              <div className="flex-1">
                <p className="text-xs text-zinc-600 mb-1.5">Meeting frequency</p>
                <div className="flex flex-wrap gap-1.5">
                  {FREQUENCIES.map(f => (
                    <button key={f} onClick={() => setFrequency(f)}
                      className={`px-2.5 py-1 rounded text-xs transition-all ${frequency === f ? 'bg-orange-500/15 text-orange-400 border border-orange-500/50' : 'bg-zinc-800 text-zinc-500 border border-zinc-700 hover:border-zinc-500'}`}
                    >{f}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-6 text-xs bg-zinc-800/50 rounded px-3 py-2">
              <span className="text-zinc-500">📅 <span className="text-orange-400 font-semibold">{meetings}</span> meetings</span>
              <span className="text-zinc-500">⚡ ~<span className="text-white font-semibold">{estMinutes} min</span> simulation</span>
              <span className="text-zinc-500">🕐 Simulates <span className="text-white font-semibold">{duration}</span> of real time</span>
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-3">{error}</p>
          )}

          <button
            onClick={handleSubmit}
            disabled={!canSubmit || loading}
            className="w-full py-4 bg-white text-black font-bold rounded-xl hover:bg-orange-500 hover:text-white transition-all disabled:bg-zinc-800 disabled:text-zinc-600 disabled:cursor-not-allowed text-sm"
          >
            {loading ? (files.length ? 'Reading documents...' : 'Setting up...') : 'Analyze & Set Up My Table →'}
          </button>

          <p className="text-center text-xs text-zinc-700">
            AI will read your documents, suggest who should be at the table, and start the simulation
          </p>
        </div>
      </div>
    </div>
  )
}
