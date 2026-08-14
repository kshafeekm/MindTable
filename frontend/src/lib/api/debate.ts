import apiClient from './client'

export interface Agent {
  name: string
  role: string
  stance: string
  reason?: string
  personality?: string
  knowledgeBase?: string
  model_id?: string
}

export interface DebateMessage {
  id: string
  agent: string
  role: string
  content: string
  meeting: number
  exchange?: number
  isUser: boolean
  stance?: string
}

export interface ScheduleConfig {
  frequency: string
  intensity?: string
  duration: string
  sessions?: number
  exchanges_per_session?: number
  between_behavior?: string
}

export async function getEnvDefaults(environment?: string) {
  const url = environment ? `/api/debate/env-defaults/${environment}` : '/api/debate/env-defaults'
  const response = await apiClient.get(url)
  return response.data
}

export async function parseDocuments(files: File[]) {
  const form = new FormData()
  files.forEach((file) => form.append('files', file))
  const response = await apiClient.post('/api/debate/parse-documents', form, {
    timeout: 120000,
  })
  return response.data
}

export async function getModels() {
  const response = await apiClient.get('/api/debate/models')
  return response.data
}

export async function suggestAgents(params: {
  user_role: string
  environment: string
  session_mode: string
  topic: string
  available_roles: string[]
  documents?: string
}) {
  const response = await apiClient.post('/api/debate/suggest-agents', params)
  return response.data
}

export async function createSession(params: {
  user_role: string
  environment: string
  session_mode: string
  topic: string
  agents: Agent[]
  documents?: string
  schedule?: Partial<ScheduleConfig>
}) {
  const response = await apiClient.post('/api/debate/create', params)
  return response.data
}

export async function getSession(sessionId: string) {
  const response = await apiClient.get(`/api/debate/${sessionId}`)
  return response.data
}

export async function runMeeting(sessionId: string) {
  const response = await apiClient.post(`/api/debate/${sessionId}/meeting`, {}, { timeout: 180000 })
  return response.data
}

export async function runRound(sessionId: string) {
  return runMeeting(sessionId)
}

export async function sendUserMessage(sessionId: string, content: string) {
  const response = await apiClient.post(`/api/debate/${sessionId}/message`, { content }, { timeout: 120000 })
  return response.data
}

export async function injectEvent(sessionId: string, event: string) {
  const response = await apiClient.post(`/api/debate/${sessionId}/inject-event`, { event })
  return response.data
}

export async function generateSummary(sessionId: string) {
  const response = await apiClient.post(`/api/debate/${sessionId}/summary`, {}, { timeout: 60000 })
  return response.data
}

export async function generateReport(sessionId: string) {
  const response = await apiClient.post(`/api/debate/${sessionId}/report`, {}, { timeout: 120000 })
  return response.data
}
