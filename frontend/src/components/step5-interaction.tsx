'use client'

import { useState, useRef, useEffect } from 'react'
import { chatWithAgent } from '@/lib/api/report'

interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: string
}

interface AgentProfile {
  username: string
  real_name: string
  profession: string
  bio: string
}

interface Props {
  reportId: string
  simulationId: string
  graphId: string
  agents: AgentProfile[]
}

export default function Step5Interaction({ reportId, simulationId, graphId, agents }: Props) {
  const [tab, setTab] = useState<'report' | 'agents'>('report')
  const [selectedAgent, setSelectedAgent] = useState<AgentProfile | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight
  }, [messages])

  const sendMessage = async () => {
    if (!input.trim() || sending) return
    const userMsg: Message = { role: 'user', content: input.trim(), timestamp: new Date().toLocaleTimeString() }
    setMessages(prev => [...prev, userMsg])
    setInput('')
    setSending(true)

    try {
      const res: any = await chatWithAgent(simulationId, userMsg.content, messages.map(m => ({ role: m.role, content: m.content })))
      const response = res?.data?.response || res?.response
      if (response) {
        setMessages(prev => [...prev, {
          role: 'assistant',
          content: response,
          timestamp: new Date().toLocaleTimeString()
        }])
      }
    } catch (e) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `Error: ${String(e)}`,
        timestamp: new Date().toLocaleTimeString()
      }])
    }
    setSending(false)
  }

  return (
    <div className="h-full flex flex-col">
      {/* Tabs */}
      <div className="flex border-b border-gray-200">
        <button
          onClick={() => { setTab('report'); setMessages([]) }}
          className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${tab === 'report' ? 'border-orange-500 text-orange-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          Report Agent
        </button>
        <button
          onClick={() => { setTab('agents'); setMessages([]) }}
          className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${tab === 'agents' ? 'border-orange-500 text-orange-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          Individual Agents ({agents.length})
        </button>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Agent List (only in agents tab) */}
        {tab === 'agents' && (
          <div className="w-64 border-r border-gray-200 overflow-y-auto">
            <div className="p-3">
              <h4 className="text-xs font-semibold text-gray-500 uppercase mb-2">Select Agent</h4>
              {agents.map((agent, i) => (
                <button
                  key={i}
                  onClick={() => { setSelectedAgent(agent); setMessages([]) }}
                  className={`w-full text-left p-3 rounded-lg mb-1 transition-colors ${
                    selectedAgent?.username === agent.username ? 'bg-orange-50 border border-orange-200' : 'hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold">
                      {agent.real_name?.[0] || '?'}
                    </div>
                    <div>
                      <div className="text-sm font-medium">{agent.real_name || agent.username}</div>
                      <div className="text-xs text-gray-400">{agent.profession}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Chat Area */}
        <div className="flex-1 flex flex-col">
          {/* Agent Info Bar */}
          {tab === 'agents' && selectedAgent && (
            <div className="p-3 bg-gray-50 border-b border-gray-200">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center text-white font-bold">
                  {selectedAgent.real_name?.[0] || '?'}
                </div>
                <div>
                  <div className="font-semibold">{selectedAgent.real_name}</div>
                  <div className="text-xs text-gray-500">{selectedAgent.profession} · {selectedAgent.bio?.slice(0, 80)}...</div>
                </div>
              </div>
            </div>
          )}

          {tab === 'report' && (
            <div className="p-3 bg-gray-50 border-b border-gray-200">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-orange-500 flex items-center justify-center text-white font-bold">R</div>
                <div>
                  <div className="font-semibold">Report Agent</div>
                  <div className="text-xs text-gray-500">Chat with the report agent for deeper analysis and insights</div>
                </div>
              </div>
            </div>
          )}

          {/* Messages */}
          <div ref={chatRef} className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="text-center text-gray-400 mt-20">
                <p className="text-lg mb-2">{tab === 'report' ? '💡' : '🤖'}</p>
                <p>{tab === 'report' ? 'Ask the Report Agent about simulation insights' : selectedAgent ? `Chat with ${selectedAgent.real_name}` : 'Select an agent to chat with'}</p>
              </div>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[70%] rounded-lg px-4 py-2 ${
                  msg.role === 'user' ? 'bg-black text-white' : 'bg-gray-100 text-gray-800'
                }`}>
                  <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                  <span className="text-xs opacity-50 mt-1 block">{msg.timestamp}</span>
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="bg-gray-100 rounded-lg px-4 py-2">
                  <div className="flex gap-1">
                    <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <div className="p-4 border-t border-gray-200">
            <div className="flex gap-2">
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendMessage()}
                placeholder={tab === 'report' ? 'Ask about simulation insights...' : selectedAgent ? `Ask ${selectedAgent.real_name}...` : 'Select an agent first'}
                disabled={sending || (tab === 'agents' && !selectedAgent)}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-orange-500 disabled:bg-gray-100"
              />
              <button
                onClick={sendMessage}
                disabled={!input.trim() || sending || (tab === 'agents' && !selectedAgent)}
                className="px-6 py-2 bg-black text-white rounded-lg font-medium hover:bg-orange-500 transition-colors disabled:bg-gray-300 disabled:cursor-not-allowed"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
