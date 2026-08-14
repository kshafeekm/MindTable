'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  getRunStatus,
  getPosts,
  getActions,
  startSimulation,
  RunStatus,
  SimulationPost,
  SimulationAction,
} from '@/lib/api/simulation';
import { generateReport, getGenerateStatus } from '@/lib/api/report';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface FeedItem {
  id: string;
  agentName: string;
  agentColor: string;
  actionType: string;
  content: string;
  platform: string;
  timestamp: string;
}

interface PlatformStatus {
  name: string;
  label: string;
  description: string;
  currentRound: number;
  maxRounds: number;
  elapsed: number;
  actionsCount: number;
  status: 'idle' | 'running' | 'completed';
}

const AGENT_COLORS = [
  '#f97316', '#3b82f6', '#22c55e', '#a855f7', '#ef4444',
  '#06b6d4', '#eab308', '#ec4899', '#14b8a6', '#f59e0b',
];

function getAgentColor(agentId: string): string {
  let hash = 0;
  for (let i = 0; i < agentId.length; i++) {
    hash = ((hash << 5) - hash + agentId.charCodeAt(i)) | 0;
  }
  return AGENT_COLORS[Math.abs(hash) % AGENT_COLORS.length];
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

interface Step3SimulationProps {
  simulationId: string;
}

export default function Step3Simulation({ simulationId }: Step3SimulationProps) {
  const router = useRouter();

  const [runStatus, setRunStatus] = useState<RunStatus | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [simulationStarted, setSimulationStarted] = useState(false);
  const [simulationCompleted, setSimulationCompleted] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const seenPostIds = useRef<Set<string>>(new Set());
  const seenActionIds = useRef<Set<string>>(new Set());

  const addLog = useCallback((msg: string) => {
    setLogs((prev) => [...prev.slice(-100), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  }, []);

  /* ---------- Platform status derived from runStatus ---------- */
  const platforms: PlatformStatus[] = [
    {
      name: 'info_plaza',
      label: 'INFO PLAZA',
      description: 'Twitter-like micro-blogging platform',
      currentRound: (runStatus?.current_round as number) ?? 0,
      maxRounds: (runStatus?.max_rounds as number) ?? 0,
      elapsed,
      actionsCount: feed.filter((f) => f.platform === 'info_plaza').length,
      status: simulationCompleted ? 'completed' : simulationStarted ? 'running' : 'idle',
    },
    {
      name: 'topic_community',
      label: 'TOPIC COMMUNITY',
      description: 'Reddit-like discussion forum',
      currentRound: (runStatus?.current_round as number) ?? 0,
      maxRounds: (runStatus?.max_rounds as number) ?? 0,
      elapsed,
      actionsCount: feed.filter((f) => f.platform === 'topic_community').length,
      status: simulationCompleted ? 'completed' : simulationStarted ? 'running' : 'idle',
    },
  ];

  const totalEvents = feed.length;

  /* ---------- Auto-scroll feed ---------- */
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  /* ---------- Start simulation ---------- */
  const handleStart = async () => {
    try {
      setStartError(null);
      setSimulationStarted(true);
      addLog('Starting dual-platform simulation...');
      await startSimulation(simulationId);
      addLog('Simulation started successfully.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start simulation';
      setStartError(msg);
      setSimulationStarted(false);
      addLog(`Error: ${msg}`);
    }
  };

  /* ---------- Polling ---------- */
  useEffect(() => {
    if (!simulationStarted || simulationCompleted) return;

    // Timer
    timerRef.current = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);

    // Poll run status and feed
    const poll = async () => {
      try {
        const status = await getRunStatus(simulationId);
        setRunStatus(status);

        if (status.current_round !== undefined) {
          addLog(`Round ${status.current_round}/${status.max_rounds ?? '?'} in progress...`);
        }

        if (status.status === 'completed' || status.status === 'finished') {
          setSimulationCompleted(true);
          addLog('Simulation completed!');
        }
      } catch {
        /* ignore polling errors */
      }

      // Fetch new posts
      try {
        const postsData = await getPosts(simulationId);
        const posts = postsData.posts ?? [];
        const newPosts: FeedItem[] = [];
        for (const post of posts) {
          if (!seenPostIds.current.has(post.id)) {
            seenPostIds.current.add(post.id);
            newPosts.push({
              id: post.id,
              agentName: (post as Record<string, unknown>).agent_name as string || post.agent_id?.slice(0, 8) || 'Agent',
              agentColor: getAgentColor(post.agent_id || ''),
              actionType: 'POST',
              content: post.content?.slice(0, 200) || '',
              platform: post.platform || 'info_plaza',
              timestamp: post.timestamp,
            });
          }
        }
        if (newPosts.length > 0) {
          setFeed((prev) => [...prev, ...newPosts].slice(-200));
        }
      } catch {
        /* ignore */
      }

      // Fetch new actions
      try {
        const actionsData = await getActions(simulationId);
        const actions = actionsData.actions ?? [];
        const newActions: FeedItem[] = [];
        for (const action of actions) {
          if (!seenActionIds.current.has(action.id)) {
            seenActionIds.current.add(action.id);
            if (action.action_type !== 'post') {
              newActions.push({
                id: action.id,
                agentName: (action as Record<string, unknown>).agent_name as string || action.agent_id?.slice(0, 8) || 'Agent',
                agentColor: getAgentColor(action.agent_id || ''),
                actionType: action.action_type?.toUpperCase() || 'ACTION',
                content: action.content?.slice(0, 200) || '',
                platform: (action as Record<string, unknown>).platform as string || 'info_plaza',
                timestamp: action.timestamp,
              });
            }
          }
        }
        if (newActions.length > 0) {
          setFeed((prev) => [...prev, ...newActions].slice(-200));
        }
      } catch {
        /* ignore */
      }
    };

    poll();
    pollingRef.current = setInterval(poll, 2000);

    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [simulationId, simulationStarted, simulationCompleted, addLog]);

  /* ---------- Generate report ---------- */
  const handleGenerateReport = async () => {
    setGeneratingReport(true);
    addLog('Generating results report...');
    try {
      const result = await generateReport(simulationId);
      const taskId = result.task_id;

      // Poll for completion
      const checkStatus = async (): Promise<void> => {
        const status = await getGenerateStatus(taskId, simulationId);
        if (status.status === 'completed') {
          const reportId = (status.result as Record<string, unknown>)?.report_id as string;
          if (reportId) {
            addLog('Report generated. Navigating...');
            router.push(`/report/${reportId}`);
          } else {
            addLog('Report generated but no report ID found.');
            setGeneratingReport(false);
          }
        } else if (status.status === 'failed') {
          addLog(`Report generation failed: ${status.error || 'Unknown error'}`);
          setGeneratingReport(false);
        } else {
          await new Promise((r) => setTimeout(r, 3000));
          return checkStatus();
        }
      };
      await checkStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate report';
      addLog(`Error: ${msg}`);
      setGeneratingReport(false);
    }
  };

  /* ---------- Auto-start if already started ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await getRunStatus(simulationId);
        if (cancelled) return;
        setRunStatus(status);
        if (status.status === 'running' || status.status === 'in_progress') {
          setSimulationStarted(true);
        } else if (status.status === 'completed' || status.status === 'finished') {
          setSimulationStarted(true);
          setSimulationCompleted(true);
        }
      } catch {
        /* ignore - simulation may not have started yet */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [simulationId]);

  /* ================================================================ */
  /*  RENDER                                                           */
  /* ================================================================ */
  return (
    <div className="flex flex-col gap-6">
      {/* Platform Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {platforms.map((platform) => (
          <div key={platform.name} className="border border-zinc-800 bg-zinc-950 p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold tracking-wider">{platform.label}</h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">{platform.description}</p>
              </div>
              <span
                className={`text-[10px] uppercase tracking-wider px-2 py-1 rounded font-bold ${
                  platform.status === 'running'
                    ? 'bg-green-500/10 text-green-500'
                    : platform.status === 'completed'
                      ? 'bg-orange-500/10 text-orange-500'
                      : 'bg-zinc-800 text-zinc-500'
                }`}
              >
                {platform.status === 'running' && (
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5 animate-pulse" />
                )}
                {platform.status}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="bg-zinc-900 border border-zinc-800 p-3 text-center">
                <div className="text-lg font-bold font-mono">
                  {platform.currentRound}/{platform.maxRounds || '?'}
                </div>
                <div className="text-[10px] text-zinc-500 uppercase tracking-wider mt-1">Rounds</div>
              </div>
              <div className="bg-zinc-900 border border-zinc-800 p-3 text-center">
                <div className="text-lg font-bold font-mono">
                  {formatElapsed(platform.elapsed)}
                </div>
                <div className="text-[10px] text-zinc-500 uppercase tracking-wider mt-1">Elapsed</div>
              </div>
              <div className="bg-zinc-900 border border-zinc-800 p-3 text-center">
                <div className="text-lg font-bold font-mono">{platform.actionsCount}</div>
                <div className="text-[10px] text-zinc-500 uppercase tracking-wider mt-1">Actions</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Total Events */}
      <div className="flex items-center justify-between border border-zinc-800 bg-zinc-950 px-6 py-3">
        <span className="text-xs text-zinc-500 uppercase tracking-wider">Total Events</span>
        <span className="font-mono font-bold text-orange-500 text-lg">{totalEvents}</span>
      </div>

      {/* Start button (if not started) */}
      {!simulationStarted && (
        <div className="text-center py-6">
          {startError && (
            <p className="text-red-500 text-sm mb-4">{startError}</p>
          )}
          <button
            onClick={handleStart}
            className="px-10 py-4 bg-orange-600 text-white font-bold tracking-wider text-sm hover:bg-orange-500 transition-colors"
          >
            Start Simulation &rarr;
          </button>
        </div>
      )}

      {/* Live Feed */}
      <div className="border border-zinc-800 bg-zinc-950">
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-800">
          <span className="text-xs text-zinc-500 uppercase tracking-wider font-mono">Live Feed</span>
          <span className="text-[10px] text-zinc-600 font-mono">{feed.length} events</span>
        </div>
        <div className="h-[360px] overflow-y-auto">
          {feed.length === 0 ? (
            <div className="flex items-center justify-center h-full text-zinc-600 text-sm">
              {simulationStarted ? 'Waiting for agent activity...' : 'Start the simulation to see live activity'}
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/50">
              {feed.map((item) => (
                <div key={item.id} className="px-5 py-3 hover:bg-zinc-900/50 transition-colors">
                  <div className="flex items-start gap-3">
                    {/* Agent avatar */}
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-black flex-shrink-0 mt-0.5"
                      style={{ backgroundColor: item.agentColor }}
                    >
                      {item.agentName.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-sm font-medium">{item.agentName}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${
                            item.actionType === 'POST'
                              ? 'bg-blue-500/10 text-blue-400'
                              : item.actionType === 'LIKE'
                                ? 'bg-pink-500/10 text-pink-400'
                                : item.actionType === 'COMMENT'
                                  ? 'bg-green-500/10 text-green-400'
                                  : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {item.actionType}
                        </span>
                        <span className="text-[10px] text-zinc-600 font-mono ml-auto">
                          {item.platform === 'topic_community' ? 'TC' : 'IP'}
                        </span>
                      </div>
                      {item.content && (
                        <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                          {item.content}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={feedEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Generate Report Button */}
      {simulationCompleted && (
        <button
          onClick={handleGenerateReport}
          disabled={generatingReport}
          className={`w-full py-4 font-bold tracking-wider text-sm transition-all ${
            generatingReport
              ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
              : 'bg-orange-600 text-white hover:bg-orange-500'
          }`}
        >
          {generatingReport ? 'Generating Report...' : 'Generate Results Report'}
        </button>
      )}

      {/* Monitor Log */}
      <div className="border border-zinc-800 bg-zinc-950">
        <div className="px-5 py-3 border-b border-zinc-800">
          <span className="text-xs text-zinc-500 uppercase tracking-wider font-mono">
            Simulation Monitor
          </span>
        </div>
        <div className="h-[160px] overflow-y-auto p-4 font-mono text-[11px] text-zinc-500 leading-relaxed">
          {logs.length === 0 ? (
            <span className="text-zinc-700">Awaiting simulation start...</span>
          ) : (
            logs.map((log, i) => (
              <div key={i} className="mb-0.5">
                {log}
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  );
}
