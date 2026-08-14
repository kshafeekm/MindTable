import { create } from "zustand";

interface PendingUpload {
  files: File[];
  simulationRequirement: string;
}

interface UploadStore {
  files: File[];
  simulationRequirement: string;
  isPending: boolean;
  setPendingUpload: (files: File[], requirement: string) => void;
  getPendingUpload: () => PendingUpload | null;
  clearPendingUpload: () => void;
}

export const useUploadStore = create<UploadStore>((set, get) => ({
  files: [],
  simulationRequirement: "",
  isPending: false,

  setPendingUpload: (files: File[], requirement: string) => {
    set({
      files,
      simulationRequirement: requirement,
      isPending: true,
    });
  },

  getPendingUpload: () => {
    const state = get();
    if (!state.isPending) return null;
    return {
      files: state.files,
      simulationRequirement: state.simulationRequirement,
    };
  },

  clearPendingUpload: () => {
    set({
      files: [],
      simulationRequirement: "",
      isPending: false,
    });
  },
}));
