export const SESSION_MODES = [
  { id: 'validate', icon: '✅', label: 'Validate', desc: 'Challenge my decision' },
  { id: 'debate', icon: '⚔️', label: 'Debate', desc: 'Argue both sides' },
  { id: 'brainstorm', icon: '💡', label: 'Brainstorm', desc: 'Generate ideas' },
  { id: 'review', icon: '🔍', label: 'Review', desc: 'Analyze a proposal' },
  { id: 'advise', icon: '🧭', label: 'Advise', desc: 'Get guidance' },
] as const

export const ENVIRONMENTS = [
  { id: 'boardroom', label: 'Boardroom', icon: '🏢' },
  { id: 'parliament', label: 'Parliament', icon: '🏛️' },
  { id: 'investment', label: 'Investment', icon: '💰' },
  { id: 'legal', label: 'Legal', icon: '⚖️' },
  { id: 'research', label: 'Research', icon: '🔬' },
  { id: 'custom', label: 'Custom', icon: '🎯' },
] as const

export const DURATIONS = ['1 day', '1 week', '2 weeks', '1 month', '2 months', '3 months'] as const
export const FREQUENCIES = ['Daily', '3x/week', '2x/week', 'Weekly', 'Biweekly'] as const

const WEEKS: Record<string, number> = {
  '1 day': 0.2,
  '1 week': 1,
  '2 weeks': 2,
  '1 month': 4,
  '2 months': 8,
  '3 months': 12,
}

const PER_WEEK: Record<string, number> = {
  Daily: 5,
  '3x/week': 3,
  '2x/week': 2,
  Weekly: 1,
  Biweekly: 0.5,
}

/** Must match backend services.debate_engine.calculate_meetings */
export function calcMeetings(duration: string, frequency: string): number {
  return Math.max(1, Math.round((WEEKS[duration] ?? 4) * (PER_WEEK[frequency] ?? 1)))
}

export function estimateMinutes(meetings: number): number {
  return Math.max(1, Math.ceil(meetings * 1.2))
}
