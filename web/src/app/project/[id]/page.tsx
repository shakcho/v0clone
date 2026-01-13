'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { DataSourceList } from '@/components/data-sources/data-source-list';
import { ChatInterface } from '@/components/chat/chat-interface';
import { CodePanel } from '@/components/preview/code-panel';
import { VersionHistory } from '@/components/generation/version-history';
import { DeployButton } from '@/components/deployment/deploy-button';
import {
  projectsApi,
  dataSourcesApi,
  generationsApi,
  previewApi,
  chatApi,
  type Project,
} from '@/lib/api';
import { useStore, apiMessageToStore, type PreviewError, type ChatMessage } from '@/lib/store';
import { formatErrorForDisplay, stripAnsiCodes, cleanMessageContent } from '@/lib/utils';
import { toast } from 'sonner';
import { 
  Database, 
  History, 
  PanelLeftClose,
  PanelLeft,
} from 'lucide-react';

export default function ProjectPage() {
  const params = useParams();
  const projectId = params.id as string;
  
  const [project, setProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingGenerations, setIsLoadingGenerations] = useState(true);
  const [showSidebar, setShowSidebar] = useState(true);
  const [selectedDataSourceIds, setSelectedDataSourceIds] = useState<string[]>([]);
  const [dataSourcesSheetOpen, setDataSourcesSheetOpen] = useState(false);

  // Handle data source selection change
  const handleDataSourceSelectionChange = useCallback(async (newSelection: string[]) => {
    setSelectedDataSourceIds(newSelection);
    // Persist to backend
    try {
      const { project: updated } = await projectsApi.update(projectId, { 
        selectedDataSources: newSelection 
      });
      setProject(updated);
    } catch (error) {
      console.error('Failed to update data source selection:', error);
      toast.error('Failed to save data source selection');
    }
  }, [projectId]);

  const {
    setCurrentProject,
    dataSources,
    setDataSources,
    generations,
    setGenerations,
    addGeneration,
    currentGeneration,
    setCurrentGeneration,
    addChatMessage: addChatMessageToStore,
    updateChatMessage: updateChatMessageInStore,
    setChatMessages: setChatMessagesInStore,
    setIsGenerating,
    setGenerationProgress,
    addGeneratedFile,
    setCurrentThinking,
    addDebugLog,
    clearPreviewError,
    resetProjectState,
    setSuggestedInput,
  } = useStore();
  
  // Bind projectId to chat message functions
  const setChatMessages = useCallback(
    (messages: ChatMessage[]) => setChatMessagesInStore(projectId, messages),
    [setChatMessagesInStore, projectId]
  );
  const addChatMessage = useCallback(
    (message: ChatMessage) => addChatMessageToStore(projectId, message),
    [addChatMessageToStore, projectId]
  );
  const updateChatMessage = useCallback(
    (id: string, updates: Partial<ChatMessage>) => updateChatMessageInStore(projectId, id, updates),
    [updateChatMessageInStore, projectId]
  );

  const loadProject = useCallback(async () => {
    try {
      const { project } = await projectsApi.get(projectId);
      setProject(project);
      setCurrentProject(project);
      // Note: Don't set selectedDataSourceIds here - let loadGenerations do it
      // from the latest generation's data sources for consistency
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load project');
    } finally {
      setIsLoading(false);
    }
  }, [projectId, setCurrentProject]);

  const loadDataSources = useCallback(async () => {
    try {
      // Load all data sources (including global ones) so user can select from them
      const { dataSources } = await dataSourcesApi.list(undefined, true);
      setDataSources(dataSources);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load data sources');
    }
  }, [setDataSources]);

  const loadGenerations = useCallback(async () => {
    try {
      const { generations } = await generationsApi.list(projectId);
      setGenerations(generations);
      
      // Set the latest completed generation as current
      const latest = generations.find((g) => g.status === 'completed');
      if (latest) {
        setCurrentGeneration(latest);
        // Initialize selected data sources from the latest generation
        // This ensures the UI shows what was actually used in the generation
        if (latest.dataSourceIds && latest.dataSourceIds.length > 0) {
          setSelectedDataSourceIds(latest.dataSourceIds);
        }
      } else {
        // No generations yet - load from project's selectedDataSources
        // We need to fetch the project to get this (project state might not be set yet)
        try {
          const { project: proj } = await projectsApi.get(projectId);
          if (proj.selectedDataSources && proj.selectedDataSources.length > 0) {
            setSelectedDataSourceIds(proj.selectedDataSources);
          }
        } catch {
          // Ignore - project might not exist or might load later
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load generations');
    } finally {
      setIsLoadingGenerations(false);
    }
  }, [projectId, setGenerations, setCurrentGeneration]);

  const loadChatMessages = useCallback(async () => {
    console.log('[ProjectPage] Loading chat messages for project:', projectId);
    try {
      const { messages } = await chatApi.list(projectId);
      console.log('[ProjectPage] Loaded chat messages:', messages.length, messages.map(m => ({
        id: m.id.slice(0, 8),
        role: m.role,
        content: m.content?.slice(0, 30) || '(empty)',
        status: m.status,
      })));
      if (messages.length > 0) {
        // Convert to store format and clean up any raw error messages
        const storeMessages = messages.map(m => {
          const storeMsg = apiMessageToStore(m);
          // Clean up error messages for user-friendly display
          storeMsg.content = cleanMessageContent(storeMsg.content);
          return storeMsg;
        });
        console.log('[ProjectPage] Setting chat messages in store');
        setChatMessages(storeMessages);
      } else {
        console.log('[ProjectPage] No messages found in database');
      }
    } catch (error) {
      console.error('[ProjectPage] Failed to load chat messages:', error);
    }
  }, [projectId, setChatMessages]);

  // Build fix prompt from error - used by both handlers
  // Returns a user-friendly prompt for display, with full context for LLM
  const buildFixPrompt = useCallback((error: PreviewError): string => {
    // Get clean, user-friendly error summary
    const errorInfo = formatErrorForDisplay(error.message);
    // Clean the raw error message of ANSI codes for LLM context
    const cleanRawError = stripAnsiCodes(error.message);
    
    // Start with a clean, readable prompt
    let fixPrompt = `Fix this error: **${errorInfo.title}**\n\n${errorInfo.summary}`;
    
    // Add file and line info (prefer extracted or fallback to error object)
    const file = errorInfo.file || error.file;
    const line = errorInfo.line || error.line;
    if (file) {
      fixPrompt += `\n\nFile: \`${file}${line ? `:${line}` : ''}\``;
    }
    
    // Only add full error details if:
    // 1. The error is fixable (not a network error)
    // 2. The raw error has significantly more info than the summary (>100 chars longer)
    const hasUsefulDetails = errorInfo.isFixable && 
      cleanRawError.length > (errorInfo.summary.length + 100);
    
    if (hasUsefulDetails) {
      // Add the full error message in a collapsed section for LLM context
      fixPrompt += `\n\n<details>\n<summary>Full error details</summary>\n\n\`\`\`\n${cleanRawError}\n\`\`\`\n</details>`;
    }
    
    // Add component stack if available (shows which component caused the error)
    if (error.componentStack) {
      const cleanStack = stripAnsiCodes(error.componentStack);
      fixPrompt += `\n\nComponent Stack:\n\`\`\`\n${cleanStack}\n\`\`\``;
    }
    
    // Add additional details/context if available
    if (error.details) {
      fixPrompt += `\n\nAdditional Context: ${stripAnsiCodes(error.details)}`;
    }
    
    return fixPrompt;
  }, []);

  // Handle suggesting a fix - puts the prompt in chat input for user to review/edit
  const handleSuggestFix = useCallback((error: PreviewError) => {
    if (!currentGeneration) {
      toast.error('No generation to fix');
      return;
    }

    const fixPrompt = buildFixPrompt(error);
    console.log('[handleSuggestFix] Putting fix prompt in chat input:', fixPrompt);
    
    // Put the prompt in the chat input for user to review/edit before sending
    setSuggestedInput(fixPrompt);
    toast.info('Fix prompt added to chat - review and send when ready');
  }, [currentGeneration, buildFixPrompt, setSuggestedInput]);

  // Handle fix error request from preview - auto-sends the fix (kept for future use)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleFixError = useCallback(async (error: PreviewError) => {
    if (!currentGeneration) {
      toast.error('No generation to fix');
      return;
    }

    const fixPrompt = buildFixPrompt(error);
    console.log('[handleFixError] Sending fix prompt:', fixPrompt);

    // Add user message about the fix (as if user typed it)
    const fixMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: fixPrompt,
      timestamp: new Date(),
    };
    addChatMessage(fixMessage);

    // Add assistant message placeholder
    const assistantMessageId = crypto.randomUUID();
    const assistantMessage: ChatMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: '🔧 Analyzing and fixing the error...',
      timestamp: new Date(),
      status: 'generating',
    };
    addChatMessage(assistantMessage);
    
    // Clear error on both frontend and backend
    clearPreviewError();
    await previewApi.clearError(currentGeneration.id).catch(() => {});
    
    setIsGenerating(true);

    // Initialize progress for the fix
    setGenerationProgress({
      generationId: currentGeneration.id,
      version: currentGeneration.version + 1,
      tasks: [],
      currentThinking: 'Analyzing error...',
      filesGenerated: [],
      isComplete: false,
      debugLogs: [],
    });

    try {
      // Use the regular stream endpoint - the orchestrator will detect "fix" intent
      // NOTE: We don't send dataSourceIds - backend fetches from project
      await generationsApi.createStream(
        {
          projectId,
          prompt: fixPrompt,
        },
        {
          onInit: (data) => {
            setGenerationProgress({
              generationId: data.generationId,
              version: data.version,
              tasks: [],
              currentThinking: 'Fixing error...',
              filesGenerated: [],
              isComplete: false,
              debugLogs: [],
            });
            updateChatMessage(assistantMessageId, { generationId: data.generationId });
          },
          onThinking: (data) => {
            setCurrentThinking(data.message);
          },
          onFileStart: (data) => {
            setCurrentThinking(`Updating ${data.path}...`);
          },
          onFileComplete: (data) => {
            addGeneratedFile(data.path);
          },
          onGenerationComplete: () => {
            setCurrentThinking('Fix complete!');
          },
          onDone: (data) => {
            // Update generations list
            if (data.generation) {
              addGeneration(data.generation);
              setCurrentGeneration(data.generation);
            }
            setIsGenerating(false);
            setGenerationProgress(null);
            
            // Update the assistant message
            updateChatMessage(assistantMessageId, {
              content: '✅ Fixed the error. The preview should now work correctly.',
              status: 'completed',
              generationId: data.generation?.id,
            });
            toast.success('Error fixed successfully');
          },
          onError: (data) => {
            setIsGenerating(false);
            toast.error(data.message || 'Failed to fix error');
            
            // Update the assistant message
            updateChatMessage(assistantMessageId, {
              content: `❌ Failed to fix: ${data.message}`,
              status: 'failed',
            });
          },
          onInterrupted: (data) => {
            setIsGenerating(false);
            const questions = data.interrupt?.questions || [];
            const questionsText = questions
              .map((q: { question?: string }, i: number) => `**${i + 1}. ${q?.question || 'Please provide more info'}**`)
              .join('\n\n');
            
            updateChatMessage(assistantMessageId, {
              content: `⚠️ **Need more information to fix the error**\n\n${data.interrupt?.message || ''}\n\n${questionsText}`,
              status: 'pending',
            });
            toast.warning('More information needed');
          },
          onDebugPrompt: (data) => {
            addDebugLog({ type: 'prompt', label: data.label, content: data.content || '' });
          },
          onDebugResponse: (data) => {
            addDebugLog({ type: 'response', label: data.label, content: data.content || '' });
          },
        }
      );
    } catch (err) {
      setIsGenerating(false);
      toast.error(err instanceof Error ? err.message : 'Fix failed');
      updateChatMessage(assistantMessageId, {
        content: `❌ Failed to fix: ${err instanceof Error ? err.message : 'Unknown error'}`,
        status: 'failed',
      });
    }
  }, [currentGeneration, buildFixPrompt, addChatMessage, clearPreviewError, setIsGenerating, setGenerationProgress, projectId, updateChatMessage, setCurrentThinking, addGeneratedFile, addGeneration, setCurrentGeneration, addDebugLog]);

  useEffect(() => {
    // Reset state first, then load fresh data
    resetProjectState();
    // Explicitly ensure isGenerating is false on page load (in case of stuck state)
    setIsGenerating(false);
    
    // Load all project data
    loadProject();
    loadDataSources();
    loadGenerations();
    loadChatMessages();
    
    return () => {
      setCurrentProject(null);
      setDataSources([]);
      setGenerations([]);
      setCurrentGeneration(null);
      setIsGenerating(false);
    };
  }, [projectId, resetProjectState, loadProject, loadDataSources, loadGenerations, loadChatMessages, setCurrentProject, setDataSources, setGenerations, setCurrentGeneration, setIsGenerating]);

  if (isLoading) {
    return (
      <div className="h-[calc(100vh-3.5rem)] flex items-center justify-center">
        <div className="space-y-4 text-center">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-4 w-64 mx-auto" />
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="h-[calc(100vh-3.5rem)] flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Project not found</h2>
          <p className="text-muted-foreground">
            The project you&apos;re looking for doesn&apos;t exist or has been deleted.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-3.5rem)] flex">
      {/* Left Panel - Chat Interface */}
      <div className={`flex flex-col border-r bg-background transition-all duration-300 ${
        showSidebar ? 'w-[420px]' : 'w-0'
      }`}>
        {showSidebar && (
          <>
            {/* Project header */}
            <div className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="font-semibold truncate">{project.name}</h1>
                <Badge variant="secondary" className="text-xs flex-shrink-0">
                  {project.designSystem}
                </Badge>
              </div>
              <div className="flex items-center gap-1">
                {/* Data Sources Sheet */}
                <Sheet open={dataSourcesSheetOpen} onOpenChange={setDataSourcesSheetOpen}>
                  <SheetTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <Database className="h-4 w-4" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-[500px] max-w-[500px] p-0 flex flex-col overflow-hidden">
                    {/* Header */}
                    <div className="px-5 py-4 border-b bg-muted/30 shrink-0">
                      <SheetHeader className="space-y-1">
                        <SheetTitle className="text-lg">Data Sources</SheetTitle>
                        <p className="text-sm text-muted-foreground font-normal">
                          Select the data sources to use in your project
                        </p>
                      </SheetHeader>
                    </div>
                    
                    {/* Content */}
                    <div className="flex-1 overflow-y-auto overflow-x-hidden">
                      <div className="p-4">
                        <DataSourceList 
                          dataSources={dataSources} 
                          selectedIds={selectedDataSourceIds}
                          onSelectionChange={handleDataSourceSelectionChange}
                          selectionMode={true}
                        />
                      </div>
                    </div>
                  </SheetContent>
                </Sheet>

                {/* Version History Sheet */}
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <History className="h-4 w-4" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-[350px]">
                    <SheetHeader>
                      <SheetTitle>Version History</SheetTitle>
                    </SheetHeader>
                    <ScrollArea className="h-[calc(100vh-8rem)] mt-4">
                      <VersionHistory generations={generations} isLoading={isLoadingGenerations} />
                    </ScrollArea>
                  </SheetContent>
                </Sheet>

                {/* Toggle sidebar button */}
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-8 w-8"
                  onClick={() => setShowSidebar(false)}
                >
                  <PanelLeftClose className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Chat interface */}
            <div className="flex-1 min-h-0">
              <ChatInterface 
                projectId={projectId} 
                project={project} 
                dataSources={dataSources}
                selectedDataSourceIds={selectedDataSourceIds}
                onOpenDataSources={() => setDataSourcesSheetOpen(true)}
                onRemoveDataSource={(id) => handleDataSourceSelectionChange(
                  selectedDataSourceIds.filter(s => s !== id)
                )}
              />
            </div>
          </>
        )}
      </div>

      {/* Collapsed sidebar toggle */}
      {!showSidebar && (
        <div className="flex-shrink-0 border-r bg-background p-2">
          <Button 
            variant="ghost" 
            size="icon" 
            className="h-8 w-8"
            onClick={() => setShowSidebar(true)}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Right Panel - Code Preview */}
      <div className="flex-1 flex flex-col min-w-0 bg-card">
        {/* Actions bar */}
        <div className="flex-shrink-0 flex items-center justify-between px-4 py-2 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            {currentGeneration && (
              <span className="text-sm text-muted-foreground">
                {currentGeneration.status === 'generating' 
                  ? 'Generating...' 
                  : `Version ${currentGeneration.version}`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {currentGeneration && currentGeneration.status === 'completed' && (
              <DeployButton generation={currentGeneration} />
            )}
          </div>
        </div>

        {/* Code panel */}
        <div className="flex-1 min-h-0">
          <CodePanel onRequestFix={handleSuggestFix} />
        </div>
      </div>
    </div>
  );
}
