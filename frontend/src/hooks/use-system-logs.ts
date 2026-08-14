"use client";

import { create } from "zustand";

const MAX_LOGS = 200;

export interface LogEntry {
  time: string;
  message: string;
}

interface SystemLogsStore {
  logs: LogEntry[];
  addLog: (message: string) => void;
}

const useSystemLogsStore = create<SystemLogsStore>((set) => ({
  logs: [],
  addLog: (message: string) => {
    const entry: LogEntry = {
      time: new Date().toISOString(),
      message,
    };
    set((state) => ({
      logs: [...state.logs, entry].slice(-MAX_LOGS),
    }));
  },
}));

export function useSystemLogs() {
  const logs = useSystemLogsStore((state) => state.logs);
  const addLog = useSystemLogsStore((state) => state.addLog);
  return { logs, addLog };
}
