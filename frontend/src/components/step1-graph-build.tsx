'use client';

import type { GraphData, Project } from '@/lib/api/graph';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface OntologyData {
  entity_types: string[];
  relation_types: string[];
  [key: string]: unknown;
}

interface Step1GraphBuildProps {
  project: Project | null;
  buildProgress: number;
  ontology: OntologyData | null;
  buildComplete: boolean;
  graphData: GraphData | null;
  onNextStep: () => void;
}

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const ENTITY_COLORS = [
  'bg-orange-100 text-orange-700 border-orange-200',
  'bg-blue-100 text-blue-700 border-blue-200',
  'bg-emerald-100 text-emerald-700 border-emerald-200',
  'bg-purple-100 text-purple-700 border-purple-200',
  'bg-red-100 text-red-700 border-red-200',
  'bg-cyan-100 text-cyan-700 border-cyan-200',
  'bg-amber-100 text-amber-700 border-amber-200',
  'bg-pink-100 text-pink-700 border-pink-200',
  'bg-indigo-100 text-indigo-700 border-indigo-200',
  'bg-lime-100 text-lime-700 border-lime-200',
];

/* ------------------------------------------------------------------ */
/*  Substep indicator                                                  */
/* ------------------------------------------------------------------ */

function SubstepIndicator({
  step,
  label,
  active,
  complete,
}: {
  step: number;
  label: string;
  active: boolean;
  complete: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono font-bold border-2 transition-all ${
          complete
            ? 'bg-green-500 border-green-500 text-white'
            : active
            ? 'bg-orange-500 border-orange-500 text-white'
            : 'bg-white border-zinc-300 text-zinc-400'
        }`}
      >
        {complete ? (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 6L5 9L10 3"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          step
        )}
      </div>
      <span
        className={`text-sm font-medium ${
          complete ? 'text-green-600' : active ? 'text-zinc-900' : 'text-zinc-400'
        }`}
      >
        {label}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function Step1GraphBuild({
  project,
  buildProgress,
  ontology,
  buildComplete,
  graphData,
  onNextStep,
}: Step1GraphBuildProps) {
  const ontologyComplete = !!ontology;
  const graphBuilding = buildProgress > 0 && !buildComplete;
  const allComplete = buildComplete;

  // Determine active substep
  const activeSubstep = allComplete ? 3 : ontologyComplete ? 2 : 1;

  const entityTypes = ontology?.entity_types || [];
  const relationTypes = ontology?.relation_types || [];
  const nodeCount = graphData?.nodes.length ?? 0;
  const edgeCount = graphData?.edges.length ?? 0;
  const uniqueTypes = graphData
    ? new Set(graphData.nodes.map((n) => n.type)).size
    : entityTypes.length;

  return (
    <div className="p-6">
      {/* ── Header ────────────────────────────────────────────────── */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs font-mono text-orange-500 font-bold">STEP 1</span>
          <span className="text-xs text-zinc-400">/</span>
          <span className="text-xs text-zinc-500">Graph Build</span>
        </div>
        <h2 className="text-xl font-semibold text-zinc-900">
          Knowledge Graph Construction
        </h2>
        {project && (
          <p className="text-sm text-zinc-500 mt-1">Project: {project.name}</p>
        )}
      </div>

      {/* ── Substep Progress ──────────────────────────────────────── */}
      <div className="flex items-center gap-2 mb-8">
        <SubstepIndicator
          step={1}
          label="Ontology Generation"
          active={activeSubstep === 1}
          complete={ontologyComplete}
        />
        <div
          className={`flex-1 h-px ${ontologyComplete ? 'bg-green-400' : 'bg-zinc-200'}`}
        />
        <SubstepIndicator
          step={2}
          label="Graph Building"
          active={activeSubstep === 2}
          complete={buildComplete}
        />
        <div
          className={`flex-1 h-px ${buildComplete ? 'bg-green-400' : 'bg-zinc-200'}`}
        />
        <SubstepIndicator
          step={3}
          label="Complete"
          active={activeSubstep === 3}
          complete={allComplete}
        />
      </div>

      {/* ── Substep 1: Ontology ───────────────────────────────────── */}
      <div
        className={`border rounded-lg p-5 mb-4 transition-all ${
          ontologyComplete
            ? 'border-green-200 bg-green-50/50'
            : activeSubstep === 1
            ? 'border-orange-200 bg-orange-50/30'
            : 'border-zinc-200 bg-zinc-50'
        }`}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-zinc-800">
            Ontology Generation
          </h3>
          {!ontologyComplete && activeSubstep === 1 && (
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs text-orange-600 font-mono">Processing...</span>
            </div>
          )}
          {ontologyComplete && (
            <span className="text-xs text-green-600 font-mono font-bold">Done</span>
          )}
        </div>

        {ontologyComplete && (
          <div className="space-y-4">
            {/* Entity types */}
            <div>
              <span className="text-xs font-mono text-zinc-500 mb-2 block">
                Entity Types ({entityTypes.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {entityTypes.map((type, i) => (
                  <span
                    key={type}
                    className={`text-xs font-mono px-2.5 py-1 rounded border ${
                      ENTITY_COLORS[i % ENTITY_COLORS.length]
                    }`}
                  >
                    {type}
                  </span>
                ))}
              </div>
            </div>

            {/* Relation types */}
            <div>
              <span className="text-xs font-mono text-zinc-500 mb-2 block">
                Relation Types ({relationTypes.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {relationTypes.map((type) => (
                  <span
                    key={type}
                    className="text-xs font-mono px-2.5 py-1 rounded border bg-zinc-100 text-zinc-600 border-zinc-200"
                  >
                    {type}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {!ontologyComplete && activeSubstep === 1 && (
          <p className="text-xs text-zinc-500">
            Analyzing uploaded documents to extract entity and relation types...
          </p>
        )}
      </div>

      {/* ── Substep 2: Graph Build ────────────────────────────────── */}
      <div
        className={`border rounded-lg p-5 mb-4 transition-all ${
          buildComplete
            ? 'border-green-200 bg-green-50/50'
            : activeSubstep === 2
            ? 'border-orange-200 bg-orange-50/30'
            : 'border-zinc-200 bg-zinc-50'
        }`}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-zinc-800">
            Graph Building
          </h3>
          {graphBuilding && (
            <span className="text-xs text-orange-600 font-mono font-bold">
              {buildProgress}%
            </span>
          )}
          {buildComplete && (
            <span className="text-xs text-green-600 font-mono font-bold">Done</span>
          )}
        </div>

        {activeSubstep >= 2 && (
          <div>
            {/* Progress bar */}
            <div className="w-full h-2 bg-zinc-200 rounded-full overflow-hidden mb-2">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  buildComplete ? 'bg-green-500' : 'bg-orange-500'
                }`}
                style={{ width: `${buildProgress}%` }}
              />
            </div>
            <p className="text-xs text-zinc-500">
              {buildComplete
                ? 'Knowledge graph has been constructed from the ontology.'
                : 'Constructing knowledge graph from extracted ontology...'}
            </p>
          </div>
        )}

        {activeSubstep < 2 && (
          <p className="text-xs text-zinc-400">
            Waiting for ontology generation to complete...
          </p>
        )}
      </div>

      {/* ── Substep 3: Complete ───────────────────────────────────── */}
      <div
        className={`border rounded-lg p-5 mb-6 transition-all ${
          allComplete
            ? 'border-green-200 bg-green-50/50'
            : 'border-zinc-200 bg-zinc-50'
        }`}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-zinc-800">
            Completion Stats
          </h3>
          {allComplete && (
            <span className="text-xs text-green-600 font-mono font-bold">Complete</span>
          )}
        </div>

        {allComplete ? (
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-white border border-zinc-200 rounded p-4 text-center">
              <div className="text-2xl font-bold text-zinc-900 font-mono">
                {nodeCount}
              </div>
              <div className="text-xs text-zinc-500 mt-1">Nodes</div>
            </div>
            <div className="bg-white border border-zinc-200 rounded p-4 text-center">
              <div className="text-2xl font-bold text-zinc-900 font-mono">
                {edgeCount}
              </div>
              <div className="text-xs text-zinc-500 mt-1">Edges</div>
            </div>
            <div className="bg-white border border-zinc-200 rounded p-4 text-center">
              <div className="text-2xl font-bold text-zinc-900 font-mono">
                {uniqueTypes}
              </div>
              <div className="text-xs text-zinc-500 mt-1">Entity Types</div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-zinc-400">
            Stats will appear once the graph is built.
          </p>
        )}
      </div>

      {/* ── Next Step Button ──────────────────────────────────────── */}
      <button
        onClick={onNextStep}
        disabled={!allComplete}
        className={`w-full py-3 px-6 rounded text-sm font-semibold tracking-wide transition-all ${
          allComplete
            ? 'bg-zinc-900 text-white hover:bg-orange-600 cursor-pointer'
            : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
        }`}
      >
        Next Step: Environment Setup &rarr;
      </button>
    </div>
  );
}
