'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { getSimulation } from '@/lib/api/simulation';
import { getProject } from '@/lib/api/graph';

export default function SimulationPage() {
  const params = useParams();
  const router = useRouter();
  const simulationId = params.simulationId as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [simulationData, setSimulationData] = useState<any>(null);
  const [projectName, setProjectName] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sim = await getSimulation(simulationId);
        if (cancelled) return;
        setSimulationData(sim as unknown as Record<string, unknown>);

        if (sim.project_id) {
          try {
            const project = await getProject(sim.project_id);
            if (!cancelled) setProjectName(project.name || sim.project_id);
          } catch {
            setProjectName(sim.project_id);
          }
        }

        // If simulation has been run, redirect to start page
        if (sim.status === 'running' || sim.status === 'completed') {
          router.replace(`/simulation/${simulationId}/start`);
          return;
        }
      } catch {
        if (!cancelled) setError('Failed to load simulation data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [simulationId, router]);

  const handleStartSimulation = () => {
    router.push(`/simulation/${simulationId}/start`);
  };

  const handleBackToProcess = () => {
    const projectId = simulationData?.project_id as string | undefined;
    if (projectId) {
      router.push(`/process/${projectId}`);
    } else {
      router.push('/');
    }
  };

  return (
    <div className="min-h-screen bg-black text-white font-mono selection:bg-orange-500/30">
      {/* Header */}
      <nav className="h-[60px] bg-black flex items-center justify-between px-10 border-b border-zinc-800/60">
        <div className="flex items-center gap-6">
          <span
            className="font-extrabold tracking-widest text-lg cursor-pointer hover:text-orange-500 transition-colors"
            onClick={() => router.push('/')}
          >
            MINDTABLE
          </span>
          <span className="text-zinc-600">|</span>
          <span className="text-sm text-zinc-400">Step 2/5 Environment Setup</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xs text-zinc-500 font-mono">
            {simulationId.slice(0, 8)}...
          </span>
        </div>
      </nav>

      <div className="max-w-[1200px] mx-auto px-10 py-16">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-32">
            <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mb-6" />
            <p className="text-zinc-500 text-sm">Loading simulation data...</p>
          </div>
        ) : error ? (
          <div className="text-center py-32">
            <div className="text-red-500 text-lg mb-4">{error}</div>
            <button
              onClick={() => router.push('/')}
              className="text-sm text-zinc-400 hover:text-white transition-colors underline"
            >
              Return to Home
            </button>
          </div>
        ) : (
          <div>
            {/* Title */}
            <div className="mb-12">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-2 h-2 bg-orange-500" />
                <span className="text-xs text-zinc-500 uppercase tracking-widest">
                  Environment Configuration
                </span>
              </div>
              <h1 className="text-3xl font-medium font-sans mb-2">
                {projectName || 'Simulation Setup'}
              </h1>
              <p className="text-zinc-500 text-sm font-sans">
                Review the environment setup and configure simulation parameters before starting.
              </p>
            </div>

            {/* Simulation Info Card */}
            <div className="border border-zinc-800 p-8 mb-8">
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <div className="text-xs text-zinc-500 mb-1 uppercase tracking-wider">Simulation ID</div>
                  <div className="text-sm text-zinc-300 font-mono">{simulationId}</div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500 mb-1 uppercase tracking-wider">Status</div>
                  <div className="text-sm">
                    <span className="text-orange-500 bg-orange-500/10 px-2 py-0.5 rounded text-xs">
                      {(simulationData?.status as string) || 'prepared'}
                    </span>
                  </div>
                </div>
                {simulationData?.graph_id && (
                  <div>
                    <div className="text-xs text-zinc-500 mb-1 uppercase tracking-wider">Graph ID</div>
                    <div className="text-sm text-zinc-300 font-mono">
                      {(simulationData.graph_id as string).slice(0, 12)}...
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-xs text-zinc-500 mb-1 uppercase tracking-wider">Created</div>
                  <div className="text-sm text-zinc-300">
                    {simulationData?.created_at
                      ? new Date(simulationData.created_at as string).toLocaleString()
                      : 'N/A'}
                  </div>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-4">
              <button
                onClick={handleBackToProcess}
                className="px-6 py-3 border border-zinc-700 text-sm hover:border-zinc-500 transition-colors"
              >
                Back to Process
              </button>
              <button
                onClick={handleStartSimulation}
                className="px-8 py-3 bg-orange-600 text-white text-sm font-bold tracking-wider hover:bg-orange-500 transition-colors"
              >
                Start Simulation &rarr;
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
