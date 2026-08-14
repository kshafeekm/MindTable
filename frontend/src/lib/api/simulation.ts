import apiClient from "./client";

export interface Simulation {
  id: string;
  project_id: string;
  graph_id: string;
  status: string;
  created_at: string;
  [key: string]: unknown;
}

export interface SimulationConfig {
  simulation_id: string;
  [key: string]: unknown;
}

export interface AgentProfile {
  id: string;
  name: string;
  platform: string;
  [key: string]: unknown;
}

export interface SimulationAction {
  id: string;
  agent_id: string;
  action_type: string;
  content: string;
  timestamp: string;
  [key: string]: unknown;
}

export interface SimulationPost {
  id: string;
  agent_id: string;
  content: string;
  platform: string;
  timestamp: string;
  [key: string]: unknown;
}

export interface RunStatus {
  simulation_id: string;
  status: string;
  current_round?: number;
  max_rounds?: number;
  [key: string]: unknown;
}

export interface TaskStatus {
  success: boolean;
  status: "pending" | "processing" | "completed" | "failed";
  result?: Record<string, unknown>;
  error?: string;
}

export async function createSimulation(projectId: string, graphId: string) {
  const response = await apiClient.post<Simulation>(
    "/api/simulation/create",
    {
      project_id: projectId,
      graph_id: graphId,
    }
  );
  return response.data;
}

export async function prepareSimulation(
  simulationId: string,
  options?: Record<string, unknown>
) {
  const response = await apiClient.post<{ task_id: string }>(
    "/api/simulation/prepare",
    {
      simulation_id: simulationId,
      ...options,
    }
  );
  return response.data;
}

export async function getPrepareStatus(taskId: string) {
  const response = await apiClient.get<TaskStatus>(
    `/api/simulation/prepare-status/${taskId}`
  );
  return response.data;
}

export async function startSimulation(
  simulationId: string,
  platform?: string,
  maxRounds?: number
) {
  const response = await apiClient.post(
    "/api/simulation/start",
    {
      simulation_id: simulationId,
      ...(platform && { platform }),
      ...(maxRounds !== undefined && { max_rounds: maxRounds }),
    }
  );
  return response.data;
}

export async function stopSimulation(simulationId: string) {
  const response = await apiClient.post(
    "/api/simulation/stop",
    {
      simulation_id: simulationId,
    }
  );
  return response.data;
}

export async function getSimulation(simulationId: string) {
  const response = await apiClient.get<Simulation>(
    `/api/simulation/${simulationId}`
  );
  return response.data;
}

export async function getProfiles(simulationId: string, platform?: string) {
  const params = platform ? { platform } : undefined;
  const response = await apiClient.get<{ profiles: AgentProfile[] }>(
    `/api/simulation/${simulationId}/profiles`,
    { params }
  );
  return response.data;
}

export async function getConfig(simulationId: string) {
  const response = await apiClient.get<SimulationConfig>(
    `/api/simulation/${simulationId}/config`
  );
  return response.data;
}

export async function getRunStatus(simulationId: string) {
  const response = await apiClient.get<RunStatus>(
    `/api/simulation/${simulationId}/run-status`
  );
  return response.data;
}

export async function getActions(simulationId: string) {
  const response = await apiClient.get<{ actions: SimulationAction[] }>(
    `/api/simulation/${simulationId}/actions`
  );
  return response.data;
}

export async function getPosts(simulationId: string) {
  const response = await apiClient.get<{ posts: SimulationPost[] }>(
    `/api/simulation/${simulationId}/posts`
  );
  return response.data;
}
