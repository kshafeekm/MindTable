'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import apiClient from '@/lib/api/client';

interface HistoryProject {
  simulation_id: string;
  project_id?: string;
  report_id?: string;
  simulation_requirement?: string;
  files?: { filename: string }[];
  created_at?: string;
  status?: string;
}

function fileTypeBadge(filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const colors: Record<string, string> = {
    pdf: 'bg-red-600',
    md: 'bg-blue-600',
    txt: 'bg-zinc-600',
  };
  return (
    <span
      className={`${colors[ext] ?? 'bg-zinc-700'} text-[10px] font-mono uppercase px-1.5 py-0.5 rounded`}
    >
      {ext}
    </span>
  );
}

export default function HistoryDatabase() {
  const router = useRouter();
  const [projects, setProjects] = useState<HistoryProject[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.get('/api/simulations');
        if (!cancelled) setProjects(res.data?.data ?? res.data ?? []);
      } catch {
        /* silently ignore */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const navigateToProject = (p: HistoryProject) => {
    if (p.report_id) {
      router.push(`/interaction/${p.report_id}`);
    } else if (p.simulation_id) {
      router.push(`/process/${p.simulation_id}`);
    }
  };

  if (loading) {
    return (
      <div className="text-center text-zinc-600 font-mono text-sm py-16">
        Loading history...
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="text-center py-16">
        <div className="text-zinc-700 text-4xl mb-4">&loz;</div>
        <div className="text-zinc-600 font-mono text-sm">
          No simulation records yet. Launch your first simulation above.
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {projects.map((project) => (
        <div
          key={project.simulation_id}
          onClick={() => navigateToProject(project)}
          className="border border-zinc-800 p-5 cursor-pointer hover:border-zinc-600 hover:bg-zinc-900/60 transition-all group"
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <span className="font-mono text-xs text-zinc-500 truncate max-w-[140px]">
              {project.simulation_id.length > 12
                ? `${project.simulation_id.slice(0, 6)}...${project.simulation_id.slice(-4)}`
                : project.simulation_id}
            </span>
            <div className="flex gap-1.5">
              <span
                className={`text-xs ${project.project_id ? 'text-orange-500' : 'text-zinc-700'}`}
                title="Graph Construction"
              >
                &loz;
              </span>
              <span
                className={`text-xs ${project.simulation_id ? 'text-orange-500' : 'text-zinc-700'}`}
                title="Environment Setup"
              >
                &#9672;
              </span>
              <span
                className={`text-xs ${project.report_id ? 'text-orange-500' : 'text-zinc-700'}`}
                title="Analysis Report"
              >
                &#9670;
              </span>
            </div>
          </div>

          {/* Files */}
          {project.files && project.files.length > 0 ? (
            <div className="flex flex-col gap-1.5 mb-3">
              {project.files.slice(0, 3).map((file, i) => (
                <div key={i} className="flex items-center gap-2 text-xs">
                  {fileTypeBadge(file.filename)}
                  <span className="text-zinc-400 truncate">
                    {file.filename.length > 20
                      ? `${file.filename.slice(0, 17)}...`
                      : file.filename}
                  </span>
                </div>
              ))}
              {project.files.length > 3 && (
                <span className="text-[10px] text-zinc-600 font-mono">
                  +{project.files.length - 3} files
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-zinc-700 mb-3">
              <span>&loz;</span>
              <span>No files</span>
            </div>
          )}

          {/* Requirement preview */}
          {project.simulation_requirement && (
            <p className="text-xs text-zinc-500 font-sans leading-relaxed line-clamp-2 group-hover:text-zinc-400 transition-colors">
              {project.simulation_requirement}
            </p>
          )}

          {/* Date */}
          {project.created_at && (
            <div className="mt-3 text-[10px] text-zinc-600 font-mono">
              {new Date(project.created_at).toLocaleDateString()}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
