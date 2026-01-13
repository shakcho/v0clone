import { create } from 'zustand';
import type { Project, DataSource, Generation, Deployment, GenerationTask, GeneratedCode, ChatMessage as ApiChatMessage } from './api';

// Chat message types (extended from API type with local fields)
export interface ChatMessage {
  id: string;
  projectId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  generationId?: string | null;
  status?: 'sending' | 'generating' | 'completed' | 'failed' | 'pending';
  metadata?: Record<string, unknown>;
  // Track if message is synced to backend
  synced?: boolean;
}

// Helper to convert API message to store message
export function apiMessageToStore(msg: ApiChatMessage): ChatMessage {
  return {
    id: msg.id,
    projectId: msg.projectId,
    role: msg.role,
    content: msg.content,
    timestamp: new Date(msg.createdAt),
    generationId: msg.generationId,
    status: msg.status,
    metadata: msg.metadata,
    synced: true,
  };
}

// Debug log entry
export interface DebugLogEntry {
  id: string;
  timestamp: Date;
  type: 'prompt' | 'response' | 'event';
  label: string;
  content: string;
  metadata?: Record<string, unknown>;
}

// Generation progress tracking
export interface GenerationProgress {
  generationId: string;
  version: number;
  tasks: GenerationTask[];
  currentThinking: string;
  filesGenerated: string[];
  isComplete: boolean;
  error?: string;
  debugLogs: DebugLogEntry[];
}

// Preview error for auto-fix
export interface PreviewError {
  type: 'build' | 'runtime' | 'module';
  message: string;
  file?: string;
  line?: number;
  column?: number;
  stack?: string;
  componentStack?: string;
  details?: string; // Additional context for the AI to understand the error
  timestamp: Date;
}

// Preview session state (persisted across tab switches)
export interface PreviewSession {
  id: string;
  generationId: string;
  port: number;
  status: 'starting' | 'running' | 'stopped' | 'error';
  url?: string;
  stoppedReason?: string;
}

// Pending interrupt - awaiting user input
export interface InterruptQuestion {
  id: string;
  dataSourceId: string;
  dataSourceName: string;
  type: 'base_url' | 'dynamic_param' | 'confirmation' | 'other';
  paramName?: string;
  question: string;
  helpText?: string;
  required: boolean;
}

export interface PendingInterrupt {
  questions: InterruptQuestion[];
  message: string;
  timestamp: Date;
}

interface AppState {
  // Current project
  currentProject: Project | null;
  setCurrentProject: (project: Project | null) => void;

  // Data sources
  dataSources: DataSource[];
  setDataSources: (dataSources: DataSource[]) => void;
  addDataSource: (dataSource: DataSource) => void;
  updateDataSource: (dataSource: DataSource) => void;
  removeDataSource: (id: string) => void;

  // Generations
  generations: Generation[];
  setGenerations: (generations: Generation[]) => void;
  addGeneration: (generation: Generation) => void;
  updateGeneration: (generation: Generation) => void;
  currentGeneration: Generation | null;
  setCurrentGeneration: (generation: Generation | null) => void;

  // Deployments
  deployments: Deployment[];
  setDeployments: (deployments: Deployment[]) => void;
  addDeployment: (deployment: Deployment) => void;
  updateDeployment: (deployment: Deployment) => void;

  // Chat messages - organized by projectId
  chatMessagesByProject: Record<string, ChatMessage[]>;
  setChatMessages: (projectId: string, messages: ChatMessage[]) => void;
  addChatMessage: (projectId: string, message: ChatMessage) => void;
  updateChatMessage: (projectId: string, id: string, updates: Partial<ChatMessage>) => void;
  clearProjectMessages: (projectId: string) => void;

  // UI State
  selectedFile: string | null;
  setSelectedFile: (path: string | null) => void;
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;
  previewUrl: string | null;
  setPreviewUrl: (url: string | null) => void;
  rightPanelView: 'code' | 'preview';
  setRightPanelView: (view: 'code' | 'preview') => void;

  // Preview error for auto-fix
  previewError: PreviewError | null;
  setPreviewError: (error: PreviewError | null) => void;
  clearPreviewError: () => void;

  // Preview session (persisted across tab switches)
  previewSession: PreviewSession | null;
  setPreviewSession: (session: PreviewSession | null) => void;
  updatePreviewSession: (updates: Partial<PreviewSession>) => void;

  // Generation progress
  generationProgress: GenerationProgress | null;
  setGenerationProgress: (progress: GenerationProgress | null) => void;
  updateGenerationProgress: (updates: Partial<GenerationProgress>) => void;
  updateTask: (taskId: string, updates: Partial<GenerationTask>) => void;
  addGeneratedFile: (path: string) => void;
  setCurrentThinking: (message: string) => void;
  addDebugLog: (log: Omit<DebugLogEntry, 'id' | 'timestamp'>) => void;

  // Pending interrupt (awaiting user input)
  pendingInterrupt: PendingInterrupt | null;
  setPendingInterrupt: (interrupt: PendingInterrupt | null) => void;

  // Suggested chat input (e.g., from error auto-fix)
  suggestedInput: string | null;
  setSuggestedInput: (input: string | null) => void;

  // Reset project-specific state (call when switching projects)
  resetProjectState: () => void;
}

export const useStore = create<AppState>((set) => ({
  // Current project
  currentProject: null,
  setCurrentProject: (project) => set({ currentProject: project }),

  // Data sources
  dataSources: [],
  setDataSources: (dataSources) => set({ dataSources }),
  addDataSource: (dataSource) =>
    set((state) => ({ dataSources: [...state.dataSources, dataSource] })),
  updateDataSource: (dataSource) =>
    set((state) => ({
      dataSources: state.dataSources.map((ds) =>
        ds.id === dataSource.id ? dataSource : ds
      ),
    })),
  removeDataSource: (id) =>
    set((state) => ({
      dataSources: state.dataSources.filter((ds) => ds.id !== id),
    })),

  // Generations
  generations: [],
  setGenerations: (generations) => set({ generations }),
  addGeneration: (generation) =>
    set((state) => ({ generations: [generation, ...state.generations] })),
  updateGeneration: (generation) =>
    set((state) => ({
      generations: state.generations.map((g) =>
        g.id === generation.id ? generation : g
      ),
      currentGeneration:
        state.currentGeneration?.id === generation.id
          ? generation
          : state.currentGeneration,
    })),
  currentGeneration: null,
  setCurrentGeneration: (generation) => set({ currentGeneration: generation }),

  // Deployments
  deployments: [],
  setDeployments: (deployments) => set({ deployments }),
  addDeployment: (deployment) =>
    set((state) => ({ deployments: [deployment, ...state.deployments] })),
  updateDeployment: (deployment) =>
    set((state) => ({
      deployments: state.deployments.map((d) =>
        d.id === deployment.id ? deployment : d
      ),
    })),

  // Chat messages - organized by projectId
  chatMessagesByProject: {},
  setChatMessages: (projectId, messages) => {
    set((state) => ({
      chatMessagesByProject: {
        ...state.chatMessagesByProject,
        [projectId]: messages,
      },
    }));
  },
  addChatMessage: (projectId, message) => {
    set((state) => {
      const currentMessages = state.chatMessagesByProject[projectId] || [];
      return {
        chatMessagesByProject: {
          ...state.chatMessagesByProject,
          [projectId]: [...currentMessages, message],
        },
      };
    });
  },
  updateChatMessage: (projectId, id, updates) => {
    set((state) => {
      const currentMessages = state.chatMessagesByProject[projectId] || [];
      return {
        chatMessagesByProject: {
          ...state.chatMessagesByProject,
          [projectId]: currentMessages.map((m) =>
            m.id === id ? { ...m, ...updates } : m
          ),
        },
      };
    });
  },
  clearProjectMessages: (projectId) => {
    set((state) => {
      const newMessages = { ...state.chatMessagesByProject };
      delete newMessages[projectId];
      return { chatMessagesByProject: newMessages };
    });
  },

  // UI State
  selectedFile: null,
  setSelectedFile: (path) => set({ selectedFile: path }),
  isGenerating: false,
  setIsGenerating: (generating) => set({ isGenerating: generating }),
  previewUrl: null,
  setPreviewUrl: (url) => set({ previewUrl: url }),
  rightPanelView: 'code',
  setRightPanelView: (view) => set({ rightPanelView: view }),

  // Preview error for auto-fix
  previewError: null,
  setPreviewError: (error) => set({ previewError: error }),
  clearPreviewError: () => set({ previewError: null }),

  // Preview session
  previewSession: null,
  setPreviewSession: (session) => set({ previewSession: session }),
  updatePreviewSession: (updates) =>
    set((state) => ({
      previewSession: state.previewSession
        ? { ...state.previewSession, ...updates }
        : null,
    })),

  // Generation progress
  generationProgress: null,
  setGenerationProgress: (progress) => set({ generationProgress: progress }),
  updateGenerationProgress: (updates) =>
    set((state) => ({
      generationProgress: state.generationProgress
        ? { ...state.generationProgress, ...updates }
        : null,
    })),
  updateTask: (taskId, updates) =>
    set((state) => ({
      generationProgress: state.generationProgress
        ? {
            ...state.generationProgress,
            tasks: state.generationProgress.tasks.map((t) =>
              t.id === taskId ? { ...t, ...updates } : t
            ),
          }
        : null,
    })),
  addGeneratedFile: (path) =>
    set((state) => ({
      generationProgress: state.generationProgress
        ? {
            ...state.generationProgress,
            filesGenerated: [...state.generationProgress.filesGenerated, path],
          }
        : null,
    })),
  setCurrentThinking: (message) =>
    set((state) => ({
      generationProgress: state.generationProgress
        ? { ...state.generationProgress, currentThinking: message }
        : null,
    })),
  addDebugLog: (log) =>
    set((state) => ({
      generationProgress: state.generationProgress
        ? {
            ...state.generationProgress,
            debugLogs: [
              ...(state.generationProgress.debugLogs || []),
              { ...log, id: crypto.randomUUID(), timestamp: new Date() },
            ],
          }
        : null,
    })),

  // Pending interrupt
  pendingInterrupt: null,
  setPendingInterrupt: (interrupt) => set({ pendingInterrupt: interrupt }),

  // Suggested chat input
  suggestedInput: null,
  setSuggestedInput: (input) => set({ suggestedInput: input }),

  // Reset all project-specific state (call when switching projects)
  // Note: chatMessagesByProject is NOT cleared - messages persist per project
  resetProjectState: () =>
    set({
      // Clear project data
      currentProject: null,
      dataSources: [],
      generations: [],
      currentGeneration: null,
      deployments: [],
      
      // Clear UI state
      selectedFile: null,
      isGenerating: false,
      previewUrl: null,
      rightPanelView: 'code',
      previewError: null,
      previewSession: null,
      generationProgress: null,
      pendingInterrupt: null,
      suggestedInput: null,
    }),
}));
