import apiClient from "./client";

export interface Report {
  id: string;
  simulation_id: string;
  status: string;
  created_at: string;
  [key: string]: unknown;
}

export interface ReportSection {
  id: string;
  title: string;
  content: string;
  order: number;
  [key: string]: unknown;
}

export interface ReportProgress {
  report_id: string;
  status: string;
  progress: number;
  current_section?: string;
  [key: string]: unknown;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatResponse {
  response: string;
  [key: string]: unknown;
}

export interface TaskStatus {
  success: boolean;
  status: "pending" | "processing" | "completed" | "failed";
  result?: Record<string, unknown>;
  error?: string;
}

export async function generateReport(
  simulationId: string,
  forceRegenerate?: boolean
) {
  const response = await apiClient.post<{ task_id: string }>(
    "/api/report/generate",
    {
      simulation_id: simulationId,
      ...(forceRegenerate !== undefined && {
        force_regenerate: forceRegenerate,
      }),
    }
  );
  return response.data;
}

export async function getGenerateStatus(
  taskId?: string,
  simulationId?: string
) {
  const params: Record<string, string> = {};
  if (taskId) params.task_id = taskId;
  if (simulationId) params.simulation_id = simulationId;

  const response = await apiClient.get<TaskStatus>(
    "/api/report/generate-status",
    { params }
  );
  return response.data;
}

export async function getReport(reportId: string) {
  const response = await apiClient.get<Report>(
    `/api/report/${reportId}`
  );
  return response.data;
}

export async function getReportProgress(reportId: string) {
  const response = await apiClient.get<ReportProgress>(
    `/api/report/${reportId}/progress`
  );
  return response.data;
}

export async function getReportSections(reportId: string) {
  const response = await apiClient.get<{ sections: ReportSection[] }>(
    `/api/report/${reportId}/sections`
  );
  return response.data;
}

export async function checkReport(simulationId: string) {
  const response = await apiClient.get<{
    exists: boolean;
    report?: Report;
  }>(`/api/report/check/${simulationId}`);
  return response.data;
}

export async function chatWithAgent(
  simulationId: string,
  message: string,
  chatHistory?: ChatMessage[]
) {
  const response = await apiClient.post<ChatResponse>(
    "/api/report/chat",
    {
      simulation_id: simulationId,
      message,
      ...(chatHistory && { chat_history: chatHistory }),
    }
  );
  return response.data;
}

export async function deleteReport(reportId: string) {
  const response = await apiClient.delete(`/api/report/${reportId}`);
  return response.data;
}
