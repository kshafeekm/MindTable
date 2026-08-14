import axios, { AxiosInstance, AxiosResponse, AxiosError } from "axios";

// Empty base URL = same origin. next.config.ts rewrites /api/* to the backend.
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";

const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 5 * 60 * 1000,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }
  return config;
});

apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    if (response.data && response.data.success === false) {
      const error = new Error(
        response.data.message || response.data.error || "Request failed"
      );
      return Promise.reject(error);
    }
    return response;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

export function getErrorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

interface RetryOptions {
  retries?: number;
  baseDelay?: number;
}

export async function requestWithRetry<T>(
  fn: () => Promise<AxiosResponse<T>>,
  options: RetryOptions = {}
): Promise<AxiosResponse<T>> {
  const { retries = 3, baseDelay = 1000 } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (attempt < retries) {
        const delay = baseDelay * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}

export default apiClient;
