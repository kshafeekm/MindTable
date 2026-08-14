import apiClient from "./client";

export interface OntologyResponse {
  success: boolean;
  task_id: string;
  message?: string;
}

export interface BuildGraphResponse {
  success: boolean;
  task_id: string;
  message?: string;
}

export interface TaskStatusResponse {
  success: boolean;
  status: "pending" | "processing" | "completed" | "failed";
  result?: Record<string, unknown>;
  error?: string;
}

export interface GraphNode {
  id: string;
  label: string;
  type: string;
  [key: string]: unknown;
}

export interface GraphEdge {
  source: string;
  target: string;
  label?: string;
  [key: string]: unknown;
}

export interface GraphData {
  id: string;
  name: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  [key: string]: unknown;
}

export interface Project {
  id: string;
  name: string;
  created_at: string;
  updated_at?: string;
  [key: string]: unknown;
}

export async function generateOntology(
  files: File[],
  simulationRequirement: string,
  projectName: string
) {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append("files", file);
  });
  formData.append("simulation_requirement", simulationRequirement);
  formData.append("project_name", projectName);

  const response = await apiClient.post<OntologyResponse>(
    "/api/graph/generate-ontology",
    formData,
    {
      headers: { "Content-Type": "multipart/form-data" },
    }
  );
  return response.data;
}

export async function buildGraph(projectId: string, graphName?: string) {
  const response = await apiClient.post<BuildGraphResponse>(
    "/api/graph/build",
    {
      project_id: projectId,
      ...(graphName && { graph_name: graphName }),
    }
  );
  return response.data;
}

export async function getTaskStatus(taskId: string) {
  const response = await apiClient.get<TaskStatusResponse>(
    `/api/graph/task-status/${taskId}`
  );
  return response.data;
}

export async function getGraphData(graphId: string) {
  const response = await apiClient.get<GraphData>(
    `/api/graph/${graphId}`
  );
  return response.data;
}

export async function getProject(projectId: string) {
  const response = await apiClient.get<Project>(
    `/api/graph/project/${projectId}`
  );
  return response.data;
}

export async function listProjects(limit?: number) {
  const params = limit ? { limit } : undefined;
  const response = await apiClient.get<{ projects: Project[] }>(
    "/api/graph/projects",
    { params }
  );
  return response.data;
}

export async function deleteProject(projectId: string) {
  const response = await apiClient.delete(
    `/api/graph/project/${projectId}`
  );
  return response.data;
}
