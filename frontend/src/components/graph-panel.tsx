'use client';

import { useRef, useEffect, useState, useCallback } from 'react';
import * as d3 from 'd3';
import type { GraphNode, GraphEdge } from '@/lib/api/graph';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface GraphPanelProps {
  graphData: { nodes: GraphNode[]; edges: GraphEdge[] } | null;
  loading: boolean;
  onNodeClick?: (node: GraphNode) => void;
  onEdgeClick?: (edge: GraphEdge) => void;
}

interface SimNode extends d3.SimulationNodeDatum {
  id: string;
  label: string;
  type: string;
  [key: string]: unknown;
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  label?: string;
  index?: number;
  sourceId: string;
  targetId: string;
  originalEdge: GraphEdge;
}

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const NODE_COLORS = [
  '#f97316', // orange
  '#3b82f6', // blue
  '#10b981', // emerald
  '#a855f7', // purple
  '#ef4444', // red
  '#06b6d4', // cyan
  '#f59e0b', // amber
  '#ec4899', // pink
  '#6366f1', // indigo
  '#84cc16', // lime
];

function getTypeColor(type: string, typeIndex: Map<string, number>): string {
  if (!typeIndex.has(type)) {
    typeIndex.set(type, typeIndex.size);
  }
  return NODE_COLORS[typeIndex.get(type)! % NODE_COLORS.length];
}

function truncateLabel(label: string, maxLen = 8): string {
  return label.length > maxLen ? label.slice(0, maxLen) + '...' : label;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function GraphPanel({
  graphData,
  loading,
  onNodeClick,
  onEdgeClick,
}: GraphPanelProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const simulationRef = useRef<d3.Simulation<SimNode, SimLink> | null>(null);

  const [showEdgeLabels, setShowEdgeLabels] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<Record<string, unknown> | null>(null);
  const [detailType, setDetailType] = useState<'node' | 'edge' | null>(null);

  const typeIndexRef = useRef<Map<string, number>>(new Map());

  /* ---------- entity types from data ---------- */
  const entityTypes = graphData
    ? [...new Set(graphData.nodes.map((n) => n.type))]
    : [];

  /* ---------- D3 rendering ---------- */
  const renderGraph = useCallback(() => {
    if (!svgRef.current || !containerRef.current || !graphData) return;

    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Clear previous
    d3.select(svgRef.current).selectAll('*').remove();
    if (simulationRef.current) {
      simulationRef.current.stop();
    }

    const svg = d3
      .select(svgRef.current)
      .attr('width', width)
      .attr('height', height);

    // Zoom container
    const g = svg.append('g');

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on('zoom', (event) => {
        g.attr('transform', event.transform);
      });

    svg.call(zoom);

    // Prepare data
    typeIndexRef.current = new Map();

    const nodes: SimNode[] = graphData.nodes.map((n) => ({
      ...n,
      id: n.id,
      label: n.label,
      type: n.type,
    }));

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    // Count edges between same pair for curve offset
    const edgePairCount = new Map<string, number>();
    const edgePairIndex = new Map<string, number>();

    const links: SimLink[] = graphData.edges
      .map((e) => {
        const sourceNode = nodeMap.get(e.source);
        const targetNode = nodeMap.get(e.target);
        if (!sourceNode || !targetNode) return null;

        const pairKey =
          e.source < e.target
            ? `${e.source}|${e.target}`
            : `${e.target}|${e.source}`;
        const count = (edgePairCount.get(pairKey) || 0) + 1;
        edgePairCount.set(pairKey, count);

        return {
          source: sourceNode,
          target: targetNode,
          label: e.label,
          sourceId: e.source,
          targetId: e.target,
          originalEdge: e,
        } as SimLink;
      })
      .filter(Boolean) as SimLink[];

    // Assign index within each pair
    const pairCounters = new Map<string, number>();
    links.forEach((link) => {
      const pairKey =
        link.sourceId < link.targetId
          ? `${link.sourceId}|${link.targetId}`
          : `${link.targetId}|${link.sourceId}`;
      const idx = (pairCounters.get(pairKey) || 0);
      pairCounters.set(pairKey, idx + 1);
      edgePairIndex.set(`${link.sourceId}|${link.targetId}|${idx}`, idx);
      (link as SimLink & { pairIdx: number; pairTotal: number }).pairIdx = idx;
      (link as SimLink & { pairIdx: number; pairTotal: number }).pairTotal =
        edgePairCount.get(pairKey) || 1;
    });

    // Arrow marker
    svg
      .append('defs')
      .append('marker')
      .attr('id', 'arrowhead')
      .attr('viewBox', '0 -5 10 10')
      .attr('refX', 25)
      .attr('refY', 0)
      .attr('markerWidth', 6)
      .attr('markerHeight', 6)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-5L10,0L0,5')
      .attr('fill', '#94a3b8');

    // Simulation
    const simulation = d3
      .forceSimulation<SimNode>(nodes)
      .force('charge', d3.forceManyBody().strength(-400))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collide', d3.forceCollide(50))
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance(150)
      );

    simulationRef.current = simulation;

    // Links
    const linkGroup = g.append('g').attr('class', 'links');

    const linkPaths = linkGroup
      .selectAll('path')
      .data(links)
      .enter()
      .append('path')
      .attr('fill', 'none')
      .attr('stroke', '#cbd5e1')
      .attr('stroke-width', 1.5)
      .attr('stroke-opacity', 0.6)
      .attr('marker-end', 'url(#arrowhead)')
      .attr('cursor', 'pointer')
      .on('click', (_event: MouseEvent, d: SimLink) => {
        const idx = links.indexOf(d);
        setSelectedEdgeIdx(idx);
        setSelectedNodeId(null);
        setDetailType('edge');
        setDetailData({
          ...d.originalEdge,
          source: d.sourceId,
          target: d.targetId,
          label: d.label,
        });
        onEdgeClick?.(d.originalEdge);
      });

    // Edge labels
    const edgeLabelGroup = g.append('g').attr('class', 'edge-labels');

    const edgeLabels = edgeLabelGroup
      .selectAll('text')
      .data(links)
      .enter()
      .append('text')
      .attr('font-size', 9)
      .attr('fill', '#94a3b8')
      .attr('text-anchor', 'middle')
      .attr('dy', -6)
      .text((d: SimLink) => d.label || '')
      .attr('visibility', showEdgeLabels ? 'visible' : 'hidden');

    // Node groups
    const nodeGroup = g.append('g').attr('class', 'nodes');

    const nodeGs = nodeGroup
      .selectAll('g')
      .data(nodes)
      .enter()
      .append('g')
      .attr('cursor', 'pointer')
      .on('click', (_event: MouseEvent, d: SimNode) => {
        setSelectedNodeId(d.id);
        setSelectedEdgeIdx(null);
        setDetailType('node');
        const { x, y, vx, vy, fx, fy, index, ...props } = d;
        setDetailData(props);
        onNodeClick?.(d as unknown as GraphNode);
      })
      .call(
        d3
          .drag<SVGGElement, SimNode>()
          .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on('drag', (event, d) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          })
      );

    // Node circles
    nodeGs
      .append('circle')
      .attr('r', 16)
      .attr('fill', (d: SimNode) => getTypeColor(d.type, typeIndexRef.current))
      .attr('stroke', '#fff')
      .attr('stroke-width', 2)
      .attr('opacity', 0.9);

    // Node labels
    nodeGs
      .append('text')
      .attr('dy', 30)
      .attr('text-anchor', 'middle')
      .attr('font-size', 10)
      .attr('fill', '#64748b')
      .attr('font-family', 'ui-monospace, monospace')
      .text((d: SimNode) => truncateLabel(d.label));

    // Tick
    simulation.on('tick', () => {
      linkPaths.attr('d', (d: SimLink & { pairIdx?: number; pairTotal?: number }) => {
        const sx = (d.source as SimNode).x!;
        const sy = (d.source as SimNode).y!;
        const tx = (d.target as SimNode).x!;
        const ty = (d.target as SimNode).y!;

        // Self-loop
        if (d.sourceId === d.targetId) {
          return `M${sx},${sy} C${sx - 50},${sy - 80} ${sx + 50},${sy - 80} ${tx},${ty}`;
        }

        const total = d.pairTotal || 1;
        const idx = d.pairIdx || 0;

        // Straight line for single edge
        if (total === 1) {
          return `M${sx},${sy} L${tx},${ty}`;
        }

        // Curved for multiple
        const dx = tx - sx;
        const dy = ty - sy;
        const dr = Math.sqrt(dx * dx + dy * dy);
        const offset = ((idx - (total - 1) / 2) * 40);
        const mx = (sx + tx) / 2 - (dy / dr) * offset;
        const my = (sy + ty) / 2 + (dx / dr) * offset;

        return `M${sx},${sy} Q${mx},${my} ${tx},${ty}`;
      });

      edgeLabels
        .attr('x', (d: SimLink) => {
          return ((d.source as SimNode).x! + (d.target as SimNode).x!) / 2;
        })
        .attr('y', (d: SimLink) => {
          return ((d.source as SimNode).y! + (d.target as SimNode).y!) / 2;
        });

      nodeGs.attr('transform', (d: SimNode) => `translate(${d.x},${d.y})`);
    });

    // Initial zoom to fit
    simulation.on('end', () => {
      const bounds = (g.node() as SVGGElement)?.getBBox();
      if (bounds) {
        const fullWidth = bounds.width + 80;
        const fullHeight = bounds.height + 80;
        const scale = Math.min(width / fullWidth, height / fullHeight, 1);
        const tx = width / 2 - (bounds.x + bounds.width / 2) * scale;
        const ty = height / 2 - (bounds.y + bounds.height / 2) * scale;
        svg
          .transition()
          .duration(500)
          .call(
            zoom.transform,
            d3.zoomIdentity.translate(tx, ty).scale(scale)
          );
      }
    });
  }, [graphData, showEdgeLabels, onNodeClick, onEdgeClick]);

  /* ---------- render on data change ---------- */
  useEffect(() => {
    renderGraph();
  }, [renderGraph]);

  /* ---------- resize handler ---------- */
  useEffect(() => {
    const handleResize = () => {
      renderGraph();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [renderGraph]);

  /* ---------- toggle edge labels ---------- */
  useEffect(() => {
    if (!svgRef.current) return;
    d3.select(svgRef.current)
      .selectAll('.edge-labels text')
      .attr('visibility', showEdgeLabels ? 'visible' : 'hidden');
  }, [showEdgeLabels]);

  /* ---------- highlight selected ---------- */
  useEffect(() => {
    if (!svgRef.current) return;

    // Reset all nodes
    d3.select(svgRef.current)
      .selectAll('.nodes g circle')
      .attr('stroke', '#fff')
      .attr('stroke-width', 2);

    // Highlight selected node
    if (selectedNodeId) {
      d3.select(svgRef.current)
        .selectAll('.nodes g')
        .filter((d: unknown) => (d as SimNode).id === selectedNodeId)
        .select('circle')
        .attr('stroke', '#f97316')
        .attr('stroke-width', 3);
    }

    // Reset all links
    d3.select(svgRef.current)
      .selectAll('.links path')
      .attr('stroke', '#cbd5e1')
      .attr('stroke-width', 1.5);

    // Highlight selected edge
    if (selectedEdgeIdx !== null) {
      d3.select(svgRef.current)
        .selectAll('.links path')
        .filter((_: unknown, i: number) => i === selectedEdgeIdx)
        .attr('stroke', '#f97316')
        .attr('stroke-width', 3);
    }
  }, [selectedNodeId, selectedEdgeIdx]);

  /* ---------- fullscreen ---------- */
  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!isFullscreen) {
      containerRef.current.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
    setIsFullscreen(!isFullscreen);
  }, [isFullscreen]);

  /* ================================================================ */
  /*  RENDER                                                           */
  /* ================================================================ */

  const nodeCount = graphData?.nodes.length ?? 0;
  const edgeCount = graphData?.edges.length ?? 0;

  return (
    <div ref={containerRef} className="h-full flex flex-col bg-white relative">
      {/* ── Toolbar ───────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-200 bg-zinc-50 shrink-0">
        <div className="flex items-center gap-4">
          <span className="text-xs font-mono text-zinc-500">
            {nodeCount} nodes | {edgeCount} edges
          </span>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-zinc-500 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showEdgeLabels}
              onChange={(e) => setShowEdgeLabels(e.target.checked)}
              className="accent-orange-500 w-3.5 h-3.5"
            />
            Show Edge Labels
          </label>
          <button
            onClick={renderGraph}
            className="text-xs text-zinc-500 hover:text-zinc-800 border border-zinc-300 px-2.5 py-1 rounded transition-colors"
            title="Refresh graph"
          >
            Refresh
          </button>
          <button
            onClick={toggleFullscreen}
            className="text-xs text-zinc-500 hover:text-zinc-800 border border-zinc-300 px-2.5 py-1 rounded transition-colors"
            title="Toggle fullscreen"
          >
            {isFullscreen ? 'Exit FS' : 'Fullscreen'}
          </button>
        </div>
      </div>

      {/* ── SVG Container ─────────────────────────────────────────── */}
      <div className="flex-1 relative overflow-hidden">
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/80 z-10">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-sm text-zinc-500 font-mono">Building graph...</span>
            </div>
          </div>
        )}

        {!graphData && !loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center">
              <div className="text-zinc-300 text-5xl mb-3">&loz;</div>
              <span className="text-sm text-zinc-400 font-mono">
                No graph data yet
              </span>
            </div>
          </div>
        )}

        <svg ref={svgRef} className="w-full h-full" />
      </div>

      {/* ── Detail Panel ──────────────────────────────────────────── */}
      {detailData && detailType && (
        <div className="absolute bottom-16 right-4 w-72 bg-white border border-zinc-200 rounded shadow-lg z-20 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 bg-zinc-50 border-b border-zinc-200">
            <span className="text-xs font-mono font-bold text-zinc-700 uppercase">
              {detailType} details
            </span>
            <button
              onClick={() => {
                setDetailData(null);
                setDetailType(null);
                setSelectedNodeId(null);
                setSelectedEdgeIdx(null);
              }}
              className="text-zinc-400 hover:text-zinc-700 text-sm leading-none"
            >
              &times;
            </button>
          </div>
          <div className="p-4 max-h-[250px] overflow-y-auto">
            {Object.entries(detailData).map(([key, value]) => {
              if (key === 'originalEdge') return null;
              return (
                <div key={key} className="flex gap-2 text-xs mb-2">
                  <span className="text-zinc-400 font-mono shrink-0 w-20 truncate">
                    {key}:
                  </span>
                  <span className="text-zinc-700 break-all">
                    {typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Entity Type Legend ─────────────────────────────────────── */}
      {entityTypes.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 border-t border-zinc-200 bg-zinc-50 shrink-0 overflow-x-auto">
          <span className="text-[10px] font-mono text-zinc-400 shrink-0 uppercase tracking-wider">
            Types:
          </span>
          {entityTypes.map((type) => (
            <div key={type} className="flex items-center gap-1.5 shrink-0">
              <div
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: getTypeColor(type, typeIndexRef.current) }}
              />
              <span className="text-[11px] text-zinc-600 font-mono">{type}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
