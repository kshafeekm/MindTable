'use client';

import { useParams, useRouter } from 'next/navigation';
import Step4Report from '@/components/step4-report';

export default function ReportPage() {
  const params = useParams();
  const router = useRouter();
  const reportId = params.reportId as string;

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
          <span className="text-sm text-zinc-400">Step 4/5 Report Generation</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xs text-zinc-600 font-mono">
            Report: {reportId.slice(0, 8)}...
          </span>
        </div>
      </nav>

      <div className="max-w-[1200px] mx-auto px-10 py-8">
        {/* Title section */}
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-2 h-2 bg-orange-500" />
            <span className="text-xs text-zinc-500 uppercase tracking-widest">
              Analysis Report
            </span>
          </div>
          <h1 className="text-2xl font-medium font-sans">
            Report Generation
          </h1>
          <p className="text-zinc-500 text-sm font-sans mt-1">
            The ReportAgent is analyzing simulation data and generating a comprehensive report.
          </p>
        </div>

        <Step4Report reportId={reportId} />
      </div>
    </div>
  );
}
