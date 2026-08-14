export interface RoomAgent {
  id?: string
  name: string
  role: string
  stance: string
  reason?: string
  personality?: string
  selected?: boolean
  knowledgeBase?: string
  knowledge_base?: string
  modelId?: string
  model_id?: string
}

export interface SetupData {
  userRole: string
  topic: string
  sessionMode: string
  environment: string
  duration: string
  frequency: string
  meetings: number
  documents?: string
  fileNames?: string[]
  suggestedRoles?: string[]
  sessionId?: string
  agents?: RoomAgent[]
}

export interface SessionConfig {
  user_role?: string
  topic?: string
  session_mode?: string
  environment?: string
  simulate_duration?: string
  meeting_frequency?: string
  total_meetings?: number
  current_meeting?: number
  status?: string
}

export interface SessionPayload {
  session_id?: string
  config?: SessionConfig
  agents?: RoomAgent[]
  messages?: ApiMessage[]
}

export interface ApiMessage {
  id?: string
  agent?: string
  agent_name?: string
  role?: string
  agent_role?: string
  content: string
  created_at?: string
  isUser?: boolean
  is_user?: number | boolean
  meeting?: number
  round?: number
  round_num?: number
}
