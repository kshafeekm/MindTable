'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import {
  getReport,
  getReportProgress,
  getReportSections,
  ReportSection,
} from '@/lib/api/report';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface SectionDisplay {
  id: string;
  order: number;
  title: string;
  content: string;
  status: 'pending' | 'generating' | 'completed';
}

interface Step4ReportProps {
  reportId: string;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function Step4Report({ reportId }: Step4ReportProps) {
  const router = useRouter();

  const [sections, setSections] = useState<SectionDisplay[]>([]);
  const [reportStatus, setReportStatus] = useState<string>('loading');
  const [simulationId, setSimulationId] = useState<string>('');
  const [elapsed, setElapsed] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [allComplete, setAllComplete] = useState(false);

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const addLog = useCallback((msg: string) => {
    setLogs((prev) => [...prev.slice(-100), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  }, []);

  const completedCount = sections.filter((s) => s.status === 'completed').length;
  const totalSections = sections.length;

  /* ---------- Initial load ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const report = await getReport(reportId);
        if (cancelled) return;
        setSimulationId(report.simulation_id);
        setReportStatus(report.status);
        addLog(`Report loaded: ${report.status}`);

        if (report.status === 'completed') {
          // Load all sections
          const sectionsData = await getReportSections(reportId);
          if (cancelled) return;
          const loaded = (sectionsData.sections ?? []).map((s: ReportSection) => ({
            id: s.id,
            order: s.order,
            title: s.title,
            content: s.content,
            status: 'completed' as const,
          }));
          loaded.sort((a: SectionDisplay, b: SectionDisplay) => a.order - b.order);
          setSections(loaded);
          setAllComplete(true);
          addLog('All sections loaded.');
        }
      } catch (err) {
        if (!cancelled) {
          addLog(`Error loading report: ${err instanceof Error ? err.message : 'Unknown'}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reportId, addLog]);

  /* ---------- Polling for in-progress reports ---------- */
  useEffect(() => {
    if (allComplete || reportStatus === 'completed') return;
    if (reportStatus === 'loading') return;

    // Timer
    timerRef.current = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);

    const poll = async () => {
      try {
        const progress = await getReportProgress(reportId);
        setReportStatus(progress.status);

        if (progress.current_section) {
          addLog(`ReportAgent generating: ${progress.current_section}`);
        }

        // Fetch sections
        const sectionsData = await getReportSections(reportId);
        const loaded = (sectionsData.sections ?? []).map((s: ReportSection) => ({
          id: s.id,
          order: s.order,
          title: s.title,
          content: s.content,
          status: (s.content ? 'completed' : 'pending') as SectionDisplay['status'],
        }));
        loaded.sort((a: SectionDisplay, b: SectionDisplay) => a.order - b.order);

        // Mark current generating section
        if (progress.current_section) {
          const idx = loaded.findIndex(
            (s: SectionDisplay) => s.title === progress.current_section && s.status !== 'completed'
          );
          if (idx >= 0) {
            loaded[idx].status = 'generating';
          }
        }

        setSections(loaded);

        if (progress.status === 'completed') {
          setAllComplete(true);
          addLog('Report generation complete!');
        }
      } catch {
        /* ignore polling errors */
      }
    };

    poll();
    pollingRef.current = setInterval(poll, 3000);

    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [reportId, reportStatus, allComplete, addLog]);

  /* ---------- Navigate to interaction ---------- */
  const handleProceed = () => {
    router.push(`/interaction/${reportId}`);
  };

  /* ================================================================ */
  /*  RENDER                                                           */
  /* ================================================================ */
  return (
    <div className="flex flex-col gap-6">
      {/* Progress bar */}
      <div className="border border-zinc-800 bg-zinc-950 p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs text-zinc-500 uppercase tracking-wider font-mono">
            Sections {completedCount}/{totalSections || '?'} completed
          </span>
          <span className="text-xs text-zinc-500 font-mono">
            Elapsed: {formatElapsed(elapsed)}
          </span>
        </div>
        <div className="w-full h-1.5 bg-zinc-800 rounded overflow-hidden">
          <div
            className="h-full bg-orange-500 transition-all duration-500"
            style={{
              width: `${totalSections > 0 ? (completedCount / totalSections) * 100 : 0}%`,
            }}
          />
        </div>
      </div>

      {/* Section outline */}
      <div className="border border-zinc-800 bg-zinc-950">
        <div className="px-5 py-3 border-b border-zinc-800">
          <span className="text-xs text-zinc-500 uppercase tracking-wider font-mono">
            Report Outline
          </span>
        </div>
        <div className="divide-y divide-zinc-800/50">
          {sections.length === 0 ? (
            <div className="p-8 text-center text-zinc-600 text-sm">
              {reportStatus === 'loading' ? 'Loading report structure...' : 'Waiting for sections...'}
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.id} className="px-5 py-4">
                {/* Section header */}
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-xs text-zinc-600 font-mono font-bold w-6">
                    {String(section.order).padStart(2, '0')}
                  </span>
                  <span className="text-sm font-medium font-sans flex-1">{section.title}</span>
                  <span
                    className={`text-[10px] uppercase tracking-wider px-2 py-0.5 rounded font-bold ${
                      section.status === 'completed'
                        ? 'bg-green-500/10 text-green-500'
                        : section.status === 'generating'
                          ? 'bg-orange-500/10 text-orange-500'
                          : 'bg-zinc-800 text-zinc-600'
                    }`}
                  >
                    {section.status === 'generating' && (
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-orange-500 mr-1.5 animate-pulse" />
                    )}
                    {section.status}
                  </span>
                </div>

                {/* Loading animation for generating */}
                {section.status === 'generating' && (
                  <div className="ml-9 mt-2">
                    <div className="flex gap-1">
                      {[0, 1, 2].map((i) => (
                        <div
                          key={i}
                          className="w-1.5 h-1.5 bg-orange-500 rounded-full animate-bounce"
                          style={{ animationDelay: `${i * 0.15}s` }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Section content */}
                {section.status === 'completed' && section.content && (
                  <div className="ml-9 mt-3 prose prose-invert prose-sm max-w-none text-zinc-400 leading-relaxed font-sans">
                    <ReactMarkdown>{section.content}</ReactMarkdown>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Proceed button */}
      {allComplete && (
        <button
          onClick={handleProceed}
          className="w-full py-4 bg-orange-600 text-white font-bold tracking-wider text-sm hover:bg-orange-500 transition-colors"
        >
          Proceed to Interaction &rarr;
        </button>
      )}

      {/* Agent activity log */}
      <div className="border border-zinc-800 bg-zinc-950">
        <div className="px-5 py-3 border-b border-zinc-800">
          <span className="text-xs text-zinc-500 uppercase tracking-wider font-mono">
            ReportAgent Activity
          </span>
        </div>
        <div className="h-[140px] overflow-y-auto p-4 font-mono text-[11px] text-zinc-500 leading-relaxed">
          {logs.length === 0 ? (
            <span className="text-zinc-700">Awaiting report generation...</span>
          ) : (
            logs.map((log, i) => (
              <div key={i} className="mb-0.5">
                {log}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
