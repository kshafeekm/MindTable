'use client'

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useRef, useEffect, useState, useCallback } from 'react'
import * as d3 from 'd3'

interface AgentNode {
  id: string
  name: string
  role: string
  stance: string
  messageCount: number
  isUser: boolean
  lastMessage?: string
  stanceHistory: string[]
}

interface RelationEdge {
  source: string
  target: string
  type: 'agrees' | 'opposes' | 'neutral' | 'responds'
  strength: number
  count: number
}

interface Message {
  agent: string
  role: string
  content: string
  meeting?: number
  exchange?: number
  isUser: boolean
}

interface Props {
  agents: Array<{ name: string; role: string; stance: string }>
  messages: Message[]
  userRole: string
  isLive: boolean
  currentMeeting: number
  totalMeetings: number
  activeAgent?: string // agent currently "speaking"
}

const STANCE_COLORS: Record<string, string> = {
  Supportive: '#22c55e',
  Skeptical: '#ef4444',
  Neutral: '#a1a1aa',
  Cautious: '#eab308',
  Analytical: '#3b82f6',
  Aggressive: '#a855f7',
}

const AGENT_COLORS = ['#3b82f6', '#22c55e', '#a855f7', '#eab308', '#ef4444', '#06b6d4', '#ec4899', '#f97316']

export default function LiveGraph({ agents, messages, userRole, isLive, currentMeeting, totalMeetings, activeAgent }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const simulationRef = useRef<d3.Simulation<any, any> | null>(null)
  const [hoveredNode, setHoveredNode] = useState<string | null>(null)
  const [dimensions, setDimensions] = useState({ width: 500, height: 400 })

  // Build graph data from messages
  const buildGraphData = useCallback(() => {
    const nodes: AgentNode[] = []
    const edgeMap: Map<string, RelationEdge> = new Map()

    // Add user node
    nodes.push({
      id: 'user',
      name: userRole,
      role: 'You',
      stance: 'Neutral',
      messageCount: messages.filter(m => m.isUser).length,
      isUser: true,
      stanceHistory: ['Neutral'],
    })

    // Add agent nodes
    agents.forEach(a => {
      const agentMsgs = messages.filter(m => m.agent === a.name && !m.isUser)
      nodes.push({
        id: a.name,
        name: a.name,
        role: a.role,
        stance: a.stance,
        messageCount: agentMsgs.length,
        isUser: false,
        lastMessage: agentMsgs[agentMsgs.length - 1]?.content,
        stanceHistory: [a.stance],
      })
    })

    // Analyze messages to build edges
    // Simple heuristic: if agent B speaks right after agent A, they're responding
    for (let i = 1; i < messages.length; i++) {
      const prev = messages[i - 1]
      const curr = messages[i]
      if (prev.agent === curr.agent) continue

      const edgeKey = [prev.agent, curr.agent].sort().join('---')
      const existing = edgeMap.get(edgeKey)

      // Determine relationship type from content
      const content = curr.content.toLowerCase()
      let type: RelationEdge['type'] = 'responds'
      if (content.includes('agree') || content.includes('support') || content.includes('good point') || content.includes('build on')) {
        type = 'agrees'
      } else if (content.includes('disagree') || content.includes('concern') || content.includes('however') || content.includes('but ') || content.includes('risk')) {
        type = 'opposes'
      }

      if (existing) {
        existing.count++
        existing.strength = Math.min(existing.strength + 0.3, 5)
        if (type !== 'responds') existing.type = type
      } else {
        edgeMap.set(edgeKey, {
          source: prev.agent === userRole ? 'user' : prev.agent,
          target: curr.agent === userRole ? 'user' : curr.agent,
          type,
          strength: 1,
          count: 1,
        })
      }
    }

    return { nodes, edges: Array.from(edgeMap.values()) }
  }, [agents, messages, userRole])

  // Resize observer
  useEffect(() => {
    if (!containerRef.current) return
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect
      setDimensions({ width, height })
    })
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [])

  // Render graph
  useEffect(() => {
    if (!svgRef.current || agents.length === 0) return

    const { width, height } = dimensions
    const { nodes, edges } = buildGraphData()

    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()

    // Defs for gradients and filters
    const defs = svg.append('defs')

    // Glow filter
    const filter = defs.append('filter').attr('id', 'glow')
    filter.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur')
    const feMerge = filter.append('feMerge')
    feMerge.append('feMergeNode').attr('in', 'coloredBlur')
    feMerge.append('feMergeNode').attr('in', 'SourceGraphic')

    // Pulse filter for active agent
    const pulseFilter = defs.append('filter').attr('id', 'pulse-glow')
    pulseFilter.append('feGaussianBlur').attr('stdDeviation', '8').attr('result', 'coloredBlur')
    const pulseMerge = pulseFilter.append('feMerge')
    pulseMerge.append('feMergeNode').attr('in', 'coloredBlur')
    pulseMerge.append('feMergeNode').attr('in', 'SourceGraphic')

    // Particle gradient for edges
    const agreesGrad = defs.append('linearGradient').attr('id', 'agrees-grad')
    agreesGrad.append('stop').attr('offset', '0%').attr('stop-color', '#22c55e').attr('stop-opacity', 0.3)
    agreesGrad.append('stop').attr('offset', '100%').attr('stop-color', '#22c55e').attr('stop-opacity', 0.8)

    const opposesGrad = defs.append('linearGradient').attr('id', 'opposes-grad')
    opposesGrad.append('stop').attr('offset', '0%').attr('stop-color', '#ef4444').attr('stop-opacity', 0.3)
    opposesGrad.append('stop').attr('offset', '100%').attr('stop-color', '#ef4444').attr('stop-opacity', 0.8)

    const g = svg.append('g')

    // Zoom
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.3, 3])
      .on('zoom', (event) => g.attr('transform', event.transform))
    svg.call(zoom)

    // Force simulation
    const simulation = d3.forceSimulation(nodes as any)
      .force('link', d3.forceLink(edges as any).id((d: any) => d.id || d.name).distance(120).strength(0.5))
      .force('charge', d3.forceManyBody().strength(-300))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collide', d3.forceCollide(60))

    simulationRef.current = simulation

    // Draw edges
    const edgeGroup = g.append('g').attr('class', 'edges')
    const links = edgeGroup.selectAll('line')
      .data(edges)
      .join('line')
      .attr('stroke', d => d.type === 'agrees' ? '#22c55e' : d.type === 'opposes' ? '#ef4444' : '#555')
      .attr('stroke-width', d => Math.max(1, d.strength))
      .attr('stroke-opacity', d => d.type === 'responds' ? 0.2 : 0.6)
      .attr('stroke-dasharray', d => d.type === 'opposes' ? '8,4' : 'none')

    // Animated particles on edges
    const particles = edgeGroup.selectAll('.particle')
      .data(edges.filter(e => e.type !== 'responds'))
      .join('circle')
      .attr('class', 'particle')
      .attr('r', 3)
      .attr('fill', d => d.type === 'agrees' ? '#22c55e' : '#ef4444')
      .attr('opacity', 0.8)

    // Draw nodes
    const nodeGroup = g.append('g').attr('class', 'nodes')
    const nodeContainers = nodeGroup.selectAll('g')
      .data(nodes)
      .join('g')
      .attr('cursor', 'pointer')
      .call(d3.drag<any, any>()
        .on('start', (event, d: any) => {
          if (!event.active) simulation.alphaTarget(0.3).restart()
          d.fx = d.x; d.fy = d.y
        })
        .on('drag', (event, d: any) => { d.fx = event.x; d.fy = event.y })
        .on('end', (event, d: any) => {
          if (!event.active) simulation.alphaTarget(0)
          d.fx = null; d.fy = null
        })
      )

    // Node outer ring (stance color)
    nodeContainers.append('circle')
      .attr('r', d => d.isUser ? 32 : 24 + Math.min(d.messageCount * 2, 12))
      .attr('fill', 'transparent')
      .attr('stroke', d => d.isUser ? '#f97316' : STANCE_COLORS[d.stance] || '#a1a1aa')
      .attr('stroke-width', 3)
      .attr('stroke-opacity', 0.4)
      .attr('filter', d => d.name === activeAgent ? 'url(#pulse-glow)' : 'none')

    // Node inner circle
    nodeContainers.append('circle')
      .attr('r', d => d.isUser ? 26 : 20 + Math.min(d.messageCount, 8))
      .attr('fill', (d, i) => d.isUser ? '#f97316' : AGENT_COLORS[i % AGENT_COLORS.length])
      .attr('stroke', '#000')
      .attr('stroke-width', 2)
      .attr('filter', 'url(#glow)')
      .attr('opacity', 0.9)

    // Node initials
    nodeContainers.append('text')
      .text(d => d.isUser ? 'You' : d.name.split(' ').map(w => w[0]).join(''))
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('fill', 'white')
      .attr('font-size', d => d.isUser ? '10px' : '11px')
      .attr('font-weight', 'bold')
      .attr('font-family', 'monospace')

    // Node name label
    nodeContainers.append('text')
      .text(d => d.isUser ? userRole : d.name.split(' ')[0])
      .attr('text-anchor', 'middle')
      .attr('dy', d => (d.isUser ? 32 : 24 + Math.min(d.messageCount, 8)) + 14)
      .attr('fill', '#ccc')
      .attr('font-size', '10px')
      .attr('font-family', 'system-ui')

    // Role label
    nodeContainers.append('text')
      .text(d => d.isUser ? '' : d.role)
      .attr('text-anchor', 'middle')
      .attr('dy', d => (d.isUser ? 32 : 24 + Math.min(d.messageCount, 8)) + 26)
      .attr('fill', '#666')
      .attr('font-size', '9px')
      .attr('font-family', 'system-ui')

    // Hover effects
    nodeContainers
      .on('mouseenter', function(event, d: any) {
        setHoveredNode(d.id || d.name)
        d3.select(this).select('circle:nth-child(2)')
          .transition().duration(200)
          .attr('r', (d as any).isUser ? 30 : 26 + Math.min((d as any).messageCount, 8))
      })
      .on('mouseleave', function(event, d: any) {
        setHoveredNode(null)
        d3.select(this).select('circle:nth-child(2)')
          .transition().duration(200)
          .attr('r', (d as any).isUser ? 26 : 20 + Math.min((d as any).messageCount, 8))
      })

    // Tick
    simulation.on('tick', () => {
      links
        .attr('x1', (d: any) => d.source.x)
        .attr('y1', (d: any) => d.source.y)
        .attr('x2', (d: any) => d.target.x)
        .attr('y2', (d: any) => d.target.y)

      nodeContainers.attr('transform', (d: any) => `translate(${d.x},${d.y})`)

      // Animate particles along edges
      const t = Date.now() / 2000
      particles
        .attr('cx', (d: any) => {
          const progress = (t * (1 + d.strength * 0.2)) % 1
          return d.source.x + (d.target.x - d.source.x) * progress
        })
        .attr('cy', (d: any) => {
          const progress = (t * (1 + d.strength * 0.2)) % 1
          return d.source.y + (d.target.y - d.source.y) * progress
        })
    })

    // Continuous particle animation
    const animateParticles = () => {
      const t = Date.now() / 2000
      particles
        .attr('cx', (d: any) => {
          if (!d.source?.x) return 0
          const progress = (t * (1 + d.strength * 0.2)) % 1
          return d.source.x + (d.target.x - d.source.x) * progress
        })
        .attr('cy', (d: any) => {
          if (!d.source?.y) return 0
          const progress = (t * (1 + d.strength * 0.2)) % 1
          return d.source.y + (d.target.y - d.source.y) * progress
        })
      requestAnimationFrame(animateParticles)
    }
    const animFrame = requestAnimationFrame(animateParticles)

    return () => {
      simulation.stop()
      cancelAnimationFrame(animFrame)
    }
  }, [agents, messages, dimensions, activeAgent, buildGraphData, userRole])

  // Find hovered agent details
  const hoveredAgent = hoveredNode ? agents.find(a => a.name === hoveredNode) : null
  const hoveredMessages = hoveredNode ? messages.filter(m => m.agent === hoveredNode).slice(-3) : []

  return (
    <div ref={containerRef} className="relative w-full h-full bg-zinc-950 rounded-xl overflow-hidden">
      {/* Background grid */}
      <div className="absolute inset-0 opacity-10" style={{
        backgroundImage: 'radial-gradient(circle, #333 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }} />

      {/* Status bar */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10">
        <div className="flex items-center gap-2 bg-black/70 backdrop-blur-sm rounded-lg px-3 py-1.5">
          <span className={`w-2 h-2 rounded-full ${isLive ? 'bg-red-500 animate-pulse' : 'bg-zinc-500'}`} />
          <span className="text-xs text-zinc-400 font-mono">
            {isLive ? 'LIVE' : 'PAUSED'} · Meeting {currentMeeting}/{totalMeetings}
          </span>
        </div>
        <div className="flex items-center gap-2 bg-black/70 backdrop-blur-sm rounded-lg px-3 py-1.5">
          <span className="text-xs text-zinc-400 font-mono">{messages.length} interactions</span>
        </div>
      </div>

      {/* Legend */}
      <div className="absolute bottom-3 left-3 flex items-center gap-3 bg-black/70 backdrop-blur-sm rounded-lg px-3 py-2 z-10">
        <div className="flex items-center gap-1">
          <div className="w-6 h-0.5 bg-green-500" />
          <span className="text-xs text-zinc-500">Agrees</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-6 h-0.5 bg-red-500" style={{ borderTop: '2px dashed #ef4444' }} />
          <span className="text-xs text-zinc-500">Opposes</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-full border-2 border-green-500 opacity-40" />
          <span className="text-xs text-zinc-500">Supportive</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-full border-2 border-red-500 opacity-40" />
          <span className="text-xs text-zinc-500">Skeptical</span>
        </div>
      </div>

      {/* Hover tooltip */}
      {hoveredAgent && (
        <div className="absolute bottom-14 left-3 max-w-xs bg-black/90 backdrop-blur-sm border border-zinc-700 rounded-lg p-3 z-20">
          <div className="text-sm font-semibold text-white">{hoveredAgent.name}</div>
          <div className="text-xs text-orange-400">{hoveredAgent.role} · {hoveredAgent.stance}</div>
          {hoveredMessages.length > 0 && (
            <div className="mt-2 text-xs text-zinc-400 italic line-clamp-3">
              &ldquo;{hoveredMessages[hoveredMessages.length - 1].content.slice(0, 120)}...&rdquo;
            </div>
          )}
        </div>
      )}

      {/* Active agent indicator */}
      {activeAgent && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 bg-orange-500/20 border border-orange-500/50 backdrop-blur-sm rounded-full px-4 py-1 z-10">
          <span className="text-xs text-orange-400 font-mono animate-pulse">
            💬 {activeAgent} is speaking...
          </span>
        </div>
      )}

      <svg ref={svgRef} width={dimensions.width} height={dimensions.height} className="w-full h-full" />

      <style jsx>{`
        @keyframes dash {
          to { stroke-dashoffset: -20; }
        }
      `}</style>
    </div>
  )
}
