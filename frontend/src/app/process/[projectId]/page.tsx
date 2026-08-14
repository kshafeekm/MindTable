'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useUploadStore } from '@/lib/store/upload-store';
import { useSystemLogs } from '@/hooks/use-system-logs';
import { usePolling } from '@/hooks/use-polling';
import {
  generateOntology,
  buildGraph,
  getTaskStatus,
  getGraphData,
  getProject,
  type GraphData,
  type GraphNode,
  type GraphEdge,
  type Project,
} from '@/lib/api/graph';
import {
  createSimulation,
  prepareSimulation,
  getPrepareStatus,
  getProfiles,
  getConfig,
  type AgentProfile,
  type SimulationConfig,
} from '@/lib/api/simulation';
import GraphPanel from '@/components/graph-panel';
import Step1GraphBuild from '@/components/step1-graph-build';
import Step2EnvSetup from '@/components/step2-env-setup';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type ViewMode = 'graph' | 'split' | 'workbench';

interface OntologyData {
  entity_types: string[];
  relation_types: string[];
  [key: string]: unknown;
}

/* ------------------------------------------------------------------ */
/*  Page Component                                                     */
/* ------------------------------------------------------------------ */

export default function ProcessPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.projectId as string;

  const { getPendingUpload, clearPendingUpload } = useUploadStore();
  const { logs, addLog } = useSystemLogs();

  /* ---------- state ---------- */
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [currentStep, setCurrentStep] = useState(1);
  const [project, setProject] = useState<Project | null>(null);
  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [ontology, setOntology] = useState<OntologyData | null>(null);
  const [buildProgress, setBuildProgress] = useState(0);
  const [graphLoading, setGraphLoading] = useState(false);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Step 2 state
  const [simulationId, setSimulationId] = useState<string | null>(null);
  const [graphId, setGraphId] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [simConfig, setSimConfig] = useState<SimulationConfig | null>(null);

  // Task tracking
  const [ontologyTaskId, setOntologyTaskId] = useState<string | null>(null);
  const [buildTaskId, setBuildTaskId] = useState<string | null>(null);
  const [prepareTaskId, setPrepareTaskId] = useState<string | null>(null);
  const [buildComplete, setBuildComplete] = useState(false);
  const [prepareComplete, setPrepareComplete] = useState(false);

  const initRef = useRef(false);

  /* ---------- poll ontology task ---------- */
  usePolling({
    fetchFn: () => getTaskStatus(ontologyTaskId!),
    interval: 3000,
    enabled: !!ontologyTaskId,
    onSuccess: async (data) => {
      if (data.status === 'completed') {
        addLog('Ontology generation completed');
        const result = data.result as Record<string, unknown> | undefined;
        if (result) {
          const ontologyResult: OntologyData = {
            entity_types: (result.entity_types as string[]) || [],
            relation_types: (result.relation_types as string[]) || [],
            ...result,
          };
          setOntology(ontologyResult);

          const pid = (result.project_id as string) || projectId;
          if (pid && pid !== 'new') {
            try {
              const proj = await getProject(pid);
              setProject(proj);
            } catch {
              /* ignore */
            }
          }

          // Start graph build
          addLog('Starting graph build...');
          setBuildProgress(10);
          try {
            const buildResult = await buildGraph(pid);
            setBuildTaskId(buildResult.task_id);
            addLog(`Graph build task started: ${buildResult.task_id}`);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Build failed';
            setError(msg);
            addLog(`Graph build error: ${msg}`);
          }
        }
        setOntologyTaskId(null);
      } else if (data.status === 'failed') {
        setError(data.error || 'Ontology generation failed');
        addLog(`Ontology generation failed: ${data.error}`);
        setOntologyTaskId(null);
      } else {
        addLog(`Ontology task status: ${data.status}`);
      }
    },
  });

  /* ---------- poll build task ---------- */
  usePolling({
    fetchFn: () => getTaskStatus(buildTaskId!),
    interval: 3000,
    enabled: !!buildTaskId,
    onSuccess: async (data) => {
      if (data.status === 'processing') {
        const progress = Math.min(90, buildProgress + 5);
        setBuildProgress(progress);
        addLog(`Graph build in progress... ${progress}%`);
      } else if (data.status === 'completed') {
        setBuildProgress(100);
        setBuildComplete(true);
        addLog('Graph build completed');

        const result = data.result as Record<string, unknown> | undefined;
        const gId = result?.graph_id as string;
        if (gId) {
          setGraphId(gId);
          try {
            const graph = await getGraphData(gId);
            setGraphData(graph);
            setGraphLoading(false);
            addLog(`Graph loaded: ${graph.nodes.length} nodes, ${graph.edges.length} edges`);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to load graph';
            addLog(`Warning: ${msg}`);
          }
        }
        setBuildTaskId(null);
      } else if (data.status === 'failed') {
        setError(data.error || 'Graph build failed');
        addLog(`Graph build failed: ${data.error}`);
        setBuildTaskId(null);
      }
    },
  });

  /* ---------- poll prepare task ---------- */
  usePolling({
    fetchFn: () => getPrepareStatus(prepareTaskId!),
    interval: 3000,
    enabled: !!prepareTaskId,
    onSuccess: async (data) => {
      if (data.status === 'completed') {
        setPrepareComplete(true);
        addLog('Simulation environment prepared');

        if (simulationId) {
          try {
            const [profilesRes, configRes] = await Promise.all([
              getProfiles(simulationId),
              getConfig(simulationId),
            ]);
            setAgents(profilesRes.profiles || []);
            setSimConfig(configRes);
            addLog(`Loaded ${profilesRes.profiles?.length || 0} agent profiles`);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to load profiles';
            addLog(`Warning: ${msg}`);
          }
        }
        setPrepareTaskId(null);
      } else if (data.status === 'failed') {
        setError(data.error || 'Preparation failed');
        addLog(`Preparation failed: ${data.error}`);
        setPrepareTaskId(null);
      } else {
        addLog(`Preparation status: ${data.status}`);
      }
    },
  });

  /* ---------- init on mount ---------- */
  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;

    if (projectId === 'new') {
      const pending = getPendingUpload();
      if (pending) {
        addLog('Starting ontology generation from uploaded files...');
        setGraphLoading(true);
        generateOntology(pending.files, pending.simulationRequirement, 'New Project')
          .then((res) => {
            setOntologyTaskId(res.task_id);
            addLog(`Ontology task created: ${res.task_id}`);
            clearPendingUpload();
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : 'Upload failed';
            setError(msg);
            addLog(`Error: ${msg}`);
            setGraphLoading(false);
          });
      } else {
        addLog('No pending upload data found. Return to homepage to start.');
      }
    } else {
      // Loading existing project
      addLog(`Loading project ${projectId}...`);
      getProject(projectId)
        .then((proj) => {
          setProject(proj);
          addLog(`Project loaded: ${proj.name}`);
        })
        .catch(() => {
          addLog('Could not load project data');
        });
    }
  }, [projectId, getPendingUpload, clearPendingUpload, addLog]);

  /* ---------- next step handler ---------- */
  const handleNextStep = useCallback(async () => {
    if (currentStep === 1 && buildComplete && graphId) {
      setCurrentStep(2);
      addLog('Advancing to Step 2: Environment Setup');

      try {
        const pId = project?.id || projectId;
        addLog('Creating simulation instance...');
        const sim = await createSimulation(pId, graphId);
        setSimulationId(sim.id);
        addLog(`Simulation created: ${sim.id}`);

        addLog('Preparing simulation environment...');
        const prep = await prepareSimulation(sim.id);
        setPrepareTaskId(prep.task_id);
        addLog(`Preparation task started: ${prep.task_id}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create simulation';
        setError(msg);
        addLog(`Error: ${msg}`);
      }
    }
  }, [currentStep, buildComplete, graphId, project, projectId, addLog]);

  /* ---------- start simulation handler ---------- */
  const handleStartSimulation = useCallback(() => {
    if (simulationId) {
      router.push(`/simulation/${simulationId}/start`);
    }
  }, [simulationId, router]);

  /* ---------- node/edge click handlers ---------- */
  const handleNodeClick = useCallback((node: GraphNode) => {
    setSelectedNode(node);
    setSelectedEdge(null);
  }, []);

  const handleEdgeClick = useCallback((edge: GraphEdge) => {
    setSelectedEdge(edge);
    setSelectedNode(null);
  }, []);

  /* ---------- view mode layout ---------- */
  const getLayoutClasses = () => {
    switch (viewMode) {
      case 'graph':
        return { left: 'flex-1', right: 'hidden' };
      case 'workbench':
        return { left: 'hidden', right: 'flex-1' };
      case 'split':
      default:
        return { left: 'flex-1', right: 'flex-1' };
    }
  };
  const layout = getLayoutClasses();

  /* ================================================================ */
  /*  RENDER                                                           */
  /* ================================================================ */
  return (
    <div className="h-screen flex flex-col bg-zinc-50 text-zinc-900 font-sans">
      {/* ── Header ────────────────────────────────────────────────── */}
      <header className="h-[56px] bg-zinc-900 text-white flex items-center justify-between px-6 shrink-0">
        {/* Left: brand */}
        <div className="flex items-center gap-6">
          <span
            className="font-extrabold tracking-widest text-sm cursor-pointer hover:text-orange-400 transition-colors"
            onClick={() => router.push('/')}
          >
            MINDTABLE
          </span>
          <div className="h-5 w-px bg-zinc-700" />
          <span className="text-xs text-zinc-400 font-mono">
            {project?.name || 'New Project'}
          </span>
        </div>

        {/* Center: view mode switcher */}
        <div className="flex items-center bg-zinc-800 rounded overflow-hidden">
          {(['graph', 'split', 'workbench'] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`px-4 py-1.5 text-xs font-mono capitalize transition-colors ${
                viewMode === mode
                  ? 'bg-orange-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>

        {/* Right: step indicator */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            {[1, 2].map((step) => (
              <div
                key={step}
                className={`w-2 h-2 rounded-full transition-colors ${
                  step === currentStep
                    ? 'bg-orange-500'
                    : step < currentStep
                    ? 'bg-green-500'
                    : 'bg-zinc-600'
                }`}
              />
            ))}
          </div>
          <span className="text-xs font-mono text-zinc-400">
            Step {currentStep}/5{' '}
            {currentStep === 1 ? 'Graph Build' : 'Environment Setup'}
          </span>
        </div>
      </header>

      {/* ── Main Content ──────────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Graph Panel */}
        <div className={`${layout.left} overflow-hidden border-r border-zinc-200`}>
          <GraphPanel
            graphData={graphData ? { nodes: graphData.nodes, edges: graphData.edges } : null}
            loading={graphLoading || !!ontologyTaskId || !!buildTaskId}
            onNodeClick={handleNodeClick}
            onEdgeClick={handleEdgeClick}
          />
        </div>

        {/* Right: Step Content */}
        <div className={`${layout.right} flex flex-col overflow-hidden`}>
          {/* Step panel */}
          <div className="flex-1 overflow-y-auto">
            {currentStep === 1 ? (
              <Step1GraphBuild
                project={project}
                buildProgress={buildProgress}
                ontology={ontology}
                buildComplete={buildComplete}
                graphData={graphData}
                onNextStep={handleNextStep}
              />
            ) : (
              <Step2EnvSetup
                simulationId={simulationId || ''}
                graphId={graphId || ''}
                projectId={projectId}
                simulationRequirement={''}
                documentText={''}
                entityTypes={[]}
                onStartSimulation={handleStartSimulation}
                onAddLog={(msg: string) => addLog(msg)}
              />
            )}
          </div>

          {/* System logs */}
          <div className="h-[200px] border-t border-zinc-200 bg-zinc-900 text-zinc-300 flex flex-col shrink-0">
            <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-700">
              <span className="text-xs font-mono text-zinc-500">System Logs</span>
              <span className="text-[10px] font-mono text-zinc-600">
                {logs.length} entries
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed space-y-0.5">
              {logs.map((log, i) => (
                <div key={i} className="flex gap-3">
                  <span className="text-zinc-600 shrink-0">
                    {new Date(log.time).toLocaleTimeString()}
                  </span>
                  <span className="text-zinc-400">{log.message}</span>
                </div>
              ))}
              {logs.length === 0 && (
                <div className="text-zinc-600">Waiting for system events...</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Error Toast ───────────────────────────────────────────── */}
      {error && (
        <div className="fixed bottom-4 right-4 bg-red-900/90 text-red-200 px-5 py-3 rounded shadow-lg font-mono text-sm flex items-center gap-3 max-w-md z-50">
          <span className="shrink-0 text-red-400">!</span>
          <span className="flex-1">{error}</span>
          <button
            onClick={() => setError(null)}
            className="text-red-400 hover:text-red-200 text-lg leading-none"
          >
            &times;
          </button>
        </div>
      )}
    </div>
  );
}
