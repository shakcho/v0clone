'use client';

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { generationsApi, chatApi, dataSourcesApi, type DataSource, type GenerationTask, type Project } from '@/lib/api';
import { useStore, type ChatMessage, type InterruptQuestion, apiMessageToStore } from '@/lib/store';
import { GenerationProgress } from '@/components/generation/generation-progress';
import { 
  Send, 
  Loader2, 
  Database, 
  Globe, 
  GitBranch,
  User,
  Bot as BotIcon,
  Sparkles,
  Check,
  X,
  AlertTriangle,
  Plus,
  Cpu,
  Workflow,
} from 'lucide-react';
import { toast } from 'sonner';
import { parseSelectionKey, formatErrorForDisplay, stripAnsiCodes, cleanMessageContent } from '@/lib/utils';

const typeIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  postgresql: Database,
  rest: Globe,
  graphql: GitBranch,
  kognitos: Cpu,
};

interface ChatInterfaceProps {
  projectId: string;
  project: Project | null;
  dataSources: DataSource[];
  /** Currently selected data source IDs (from parent) */
  selectedDataSourceIds: string[];
  /** Open the data sources drawer */
  onOpenDataSources: () => void;
  /** Remove a data source from selection */
  onRemoveDataSource: (id: string) => void;
}

export function ChatInterface({ 
  projectId, 
  project, 
  dataSources,
  selectedDataSourceIds,
  onOpenDataSources,
  onRemoveDataSource,
}: ChatInterfaceProps) {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  
  const {
    chatMessagesByProject,
    addChatMessage: addChatMessageToStore,
    updateChatMessage: updateChatMessageInStore,
    addGeneration,
    setCurrentGeneration,
    isGenerating,
    setIsGenerating,
    generationProgress,
    setGenerationProgress,
    updateTask,
    addGeneratedFile,
    setCurrentThinking,
    addDebugLog,
    pendingInterrupt,
    setPendingInterrupt,
    updateDataSource,
    suggestedInput,
    setSuggestedInput,
  } = useStore();

  // Get messages for the current project (memoized to prevent unnecessary re-renders)
  const chatMessages = useMemo(() => {
    return chatMessagesByProject[projectId] || [];
  }, [chatMessagesByProject, projectId]);
  
  // Helper functions that bind projectId
  const addChatMessage = useCallback(
    (message: ChatMessage) => addChatMessageToStore(projectId, message),
    [addChatMessageToStore, projectId]
  );
  const updateChatMessage = useCallback(
    (id: string, updates: Partial<ChatMessage>) => updateChatMessageInStore(projectId, id, updates),
    [updateChatMessageInStore, projectId]
  );

  const availableSources = dataSources.filter((ds) => ds.schema);
  
  // Build a list of selected items (data sources or automations)
  // Each item has: key (selection key), name, type, icon, dataSource
  interface SelectedItem {
    key: string;  // The full selection key (dataSourceId or dataSourceId:automationId)
    name: string;
    type: DataSource['type'];
    isAutomation: boolean;
    dataSource: DataSource;
  }
  
  const selectedItems = useMemo(() => {
    const items: SelectedItem[] = [];
    
    for (const selectionKey of selectedDataSourceIds) {
      const parsed = parseSelectionKey(selectionKey);
      const ds = availableSources.find(d => d.id === parsed.dataSourceId);
      
      if (!ds) continue;
      
      if (parsed.isAutomation && ds.type === 'kognitos') {
        // This is a Kognitos automation selection
        const kognitos = (ds.schema?.parsed as { kognitos?: { automations?: Array<{ id: string; displayName?: string; name?: string }> } })?.kognitos;
        const automation = kognitos?.automations?.find(a => a.id === parsed.automationId);
        
        if (automation) {
          items.push({
            key: selectionKey,
            name: automation.displayName || automation.name || parsed.automationId!,
            type: 'kognitos',
            isAutomation: true,
            dataSource: ds,
          });
        }
      } else {
        // Regular data source selection
        items.push({
          key: selectionKey,
          name: ds.name,
          type: ds.type,
          isAutomation: false,
          dataSource: ds,
        });
      }
    }
    
    return items;
  }, [selectedDataSourceIds, availableSources]);
  

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, generationProgress]);
  
  // Populate input field when suggestedInput is set (e.g., from error auto-fix)
  useEffect(() => {
    if (suggestedInput) {
      setInput(suggestedInput);
      setSuggestedInput(null); // Clear it after using
      // Focus the textarea
      textareaRef.current?.focus();
    }
  }, [suggestedInput, setSuggestedInput]);


  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    
    if (!input.trim()) return;
    
    // Data sources are optional - users can build static UIs without them

    const messageContent = input.trim();
    setInput('');
    setIsGenerating(true);

    // Check if there's a pending interrupt - user might be providing answers
    if (pendingInterrupt && pendingInterrupt.questions.length > 0) {
      console.log('[ChatInterface] Processing response to pending interrupt:', pendingInterrupt);
      
      // For base_url questions, update the data source configuration
      for (const question of pendingInterrupt.questions) {
        if (question.type === 'base_url' && question.dataSourceId !== 'system') {
          console.log(`[ChatInterface] Updating data source ${question.dataSourceId} with base URL: ${messageContent}`);
          try {
            // Find the data source to get its current config
            const ds = dataSources.find(d => d.id === question.dataSourceId);
            if (ds) {
              // Update the data source with the provided base URL
              const updatedDataSource = await dataSourcesApi.update(question.dataSourceId, {
                config: { ...ds.config, baseUrl: messageContent } as typeof ds.config,
              });
              // Update local store
              updateDataSource(updatedDataSource.dataSource);
              toast.success('Base URL updated');
            }
          } catch (err) {
            console.error('Failed to update data source:', err);
            toast.error('Failed to update data source configuration');
          }
        }
      }
      
      // Clear the pending interrupt
      setPendingInterrupt(null);
    }

    // Create user message and persist to backend
    let userMessage: ChatMessage;
    console.log('[ChatInterface] Creating user message with content:', messageContent.slice(0, 100));
    try {
      const { message } = await chatApi.create({
        projectId,
        role: 'user',
        content: messageContent,
        status: 'completed',
      });
      userMessage = apiMessageToStore(message);
      console.log('[ChatInterface] User message created via API:', userMessage.id, userMessage.content?.slice(0, 50));
    } catch (err) {
      console.error('[ChatInterface] Failed to create user message via API:', err);
      // Fallback to local message if backend fails
      userMessage = {
        id: crypto.randomUUID(),
        projectId,
        role: 'user',
        content: messageContent,
        timestamp: new Date(),
        status: 'completed',
        synced: false,
      };
      console.log('[ChatInterface] Using fallback user message:', userMessage.id);
    }
    console.log('[ChatInterface] Adding user message to store:', userMessage.id, 'content:', userMessage.content?.slice(0, 50));
    addChatMessage(userMessage);

    // Create assistant message placeholder and persist
    let assistantMessage: ChatMessage;
    let assistantMessageId: string;
    const placeholderContent = 'Generating UI...';
    try {
      const { message } = await chatApi.create({
        projectId,
        role: 'assistant',
        content: placeholderContent,
        status: 'generating',
      });
      assistantMessage = apiMessageToStore(message);
      assistantMessageId = message.id;
    } catch (error) {
      console.error('Failed to create assistant message:', error);
      assistantMessageId = crypto.randomUUID();
      assistantMessage = {
        id: assistantMessageId,
        projectId,
        role: 'assistant',
        content: placeholderContent,
        timestamp: new Date(),
        status: 'generating',
        synced: false,
      };
    }
    addChatMessage(assistantMessage);

    // Initialize progress with placeholder tasks
    setGenerationProgress({
      generationId: '',
      version: 0,
      tasks: [
        { id: 'init', title: 'Starting generation...', description: 'Connecting to AI', status: 'in_progress' },
      ],
      currentThinking: 'Initializing...',
      filesGenerated: [],
      isComplete: false,
      debugLogs: [],
    });

    try {
      // Use streaming API
      // NOTE: We don't send dataSourceIds - the backend fetches them from the project
      // This ensures data sources are managed at the project level, not per-request
      await generationsApi.createStream(
        {
          projectId,
          prompt: userMessage.content,
        },
        {
          onInit: (data) => {
            // Initialize progress tracking
            setGenerationProgress({
              generationId: data.generationId,
              version: data.version,
              tasks: [],
              currentThinking: 'Analyzing your request...',
              filesGenerated: [],
              isComplete: false,
              debugLogs: [],
            });
            
            updateChatMessage(assistantMessageId, {
              generationId: data.generationId,
            });
            
            addDebugLog({
              type: 'event',
              label: 'INIT',
              content: JSON.stringify(data, null, 2),
            });
          },
          
          onTaskStart: (task) => {
            // Use updateGenerationProgress to add new task
            const currentProgress = useStore.getState().generationProgress;
            if (currentProgress) {
              setGenerationProgress({
                ...currentProgress,
                tasks: [...currentProgress.tasks.filter(t => t.id !== task.id), task],
              });
            }
          },
          
          onTaskUpdate: (task) => {
            updateTask(task.id, task);
          },
          
          onTaskComplete: (task) => {
            updateTask(task.id, { status: 'completed', completedAt: new Date().toISOString() });
          },
          
          onThinking: (data) => {
            setCurrentThinking(data.message);
          },
          
          onFileStart: (data) => {
            setCurrentThinking(`Writing ${data.path}...`);
          },
          
          onFileComplete: (data) => {
            addGeneratedFile(data.path);
          },
          
          onGenerationComplete: () => {
            // Generation is complete but we wait for the full result
          },
          
          onDebugPrompt: (data) => {
            addDebugLog({
              type: 'prompt',
              label: data.label,
              content: data.content,
            });
          },
          
          onDebugResponse: (data) => {
            addDebugLog({
              type: 'response',
              label: data.label,
              content: data.content,
              metadata: { length: data.length, elapsed: data.elapsed },
            });
          },
          
          onDone: async (data) => {
            console.log('[ChatInterface] onDone received:', data);
            console.log('[ChatInterface] Generation object:', data.generation);
            console.log('[ChatInterface] Generation files:', data.generation?.generatedCode?.files?.length);
            console.log('[ChatInterface] Generation ID:', data.generation?.id);
            console.log('[ChatInterface] Generation status:', data.generation?.status);
            
            if (!data.generation) {
              console.error('[ChatInterface] ERROR: data.generation is undefined or null!');
              toast.error('Generation completed but no data received');
              setIsGenerating(false);
              return;
            }
            
            // Update store
            console.log('[ChatInterface] Calling addGeneration...');
            addGeneration(data.generation);
            
            console.log('[ChatInterface] Calling setCurrentGeneration...');
            setCurrentGeneration(data.generation);
            
            // Verify the store was updated
            const storeState = useStore.getState();
            console.log('[ChatInterface] Store state after update:');
            console.log('  - currentGeneration:', storeState.currentGeneration?.id);
            console.log('  - generations count:', storeState.generations.length);
            
            // Use the operation summary from the backend if available
            // Type assertion needed because the SSE response can include additional fields
            const rawData = data as { 
              generation: typeof data.generation;
              operationSummary?: {
                intent?: string;
                message?: string;
                filesCreated?: string[];
                filesUpdated?: string[];
                fileCount?: number;
              };
            };
            const operationSummary = rawData.operationSummary;
            
            // Build a descriptive message based on what the agent actually did
            let completedContent: string;
            if (operationSummary?.message) {
              // Use the backend-provided message
              completedContent = operationSummary.message;
              // Add details about files if it was a multi-file operation
              if (operationSummary.fileCount && operationSummary.fileCount > 1) {
                completedContent += `\n\nCheck out the code on the right panel.`;
              }
            } else {
              // Fallback to generic message
              const fileCount = data.generation?.generatedCode?.files?.length || 0;
              completedContent = `✨ Generated ${fileCount} files for your UI! Check out the code on the right panel.`;
            }
            
            // Update local state
            updateChatMessage(assistantMessageId, {
              content: completedContent,
              status: 'completed',
              generationId: data.generation?.id,
            });
            
            // Persist to backend
            chatApi.update(assistantMessageId, {
              content: completedContent,
              status: 'completed',
              generationId: data.generation?.id,
            }).catch(console.error);
            
            const currentProgress = useStore.getState().generationProgress;
            if (currentProgress) {
              setGenerationProgress({
                ...currentProgress,
                isComplete: true,
              });
            }
            
            setIsGenerating(false);
            console.log('[ChatInterface] Done processing complete, isGenerating set to false');
            toast.success('Generation complete!');
          },
          
          onError: async (data) => {
            // Log the full error for debugging
            console.error('[Generation Error]', data.message);
            
            // ALWAYS format the error for clean display (strips ANSI codes, extracts key info)
            const errorInfo = formatErrorForDisplay(data.message);
            
            // User-friendly content for chat bubble - no "attempting to fix" since auto-fix happens at preview level
            const userFriendlyContent = `❌ **${errorInfo.title}**\n\n${errorInfo.summary}${errorInfo.file ? `\n\n📁 \`${errorInfo.file}${errorInfo.line ? `:${errorInfo.line}` : ''}\`` : ''}`;
            
            // Update local state with user-friendly message
            updateChatMessage(assistantMessageId, {
              content: userFriendlyContent,
              status: 'failed',
            });
            
            // Persist to backend with user-friendly message (UI display)
            chatApi.update(assistantMessageId, {
              content: userFriendlyContent,
              status: 'failed',
            }).catch(console.error);
            
            // Keep the progress state with FULL error (stripped of ANSI) for debugging visibility and LLM processing
            const cleanFullError = stripAnsiCodes(data.message);
            const currentProgress = useStore.getState().generationProgress;
            if (currentProgress) {
              // Add FULL cleaned error to debug logs so it's preserved for LLM
              addDebugLog({
                type: 'event',
                label: 'ERROR',
                content: cleanFullError, // Full error for LLM (but without ANSI codes)
              });
              
              setGenerationProgress({
                ...currentProgress,
                error: cleanFullError, // Store clean version
                isComplete: true,
              });
            }
            
            setIsGenerating(false);
            // Show clean error in toast too
            toast.error(`${errorInfo.title}: ${errorInfo.summary}`);
          },
          
          onInterrupted: async (data) => {
            console.log('[ChatInterface] Generation interrupted - user input required:', data);
            
            // Guard against missing interrupt data
            if (!data.interrupt) {
              console.warn('[ChatInterface] Received interrupted event but data.interrupt is undefined');
              return;
            }
            
            // Build a message showing the questions
            const questions = data.interrupt.questions || [];
            const questionsText = questions
              .map((q, i) => {
                // Handle both string questions and object questions
                const questionText = typeof q === 'string' ? q : (q?.question || 'Please provide more information');
                const helpText = typeof q === 'object' && q?.helpText ? `\n   _${q.helpText}_` : '';
                return `**${i + 1}. ${questionText}**${helpText}`;
              })
              .join('\n\n');
            
            const interruptMessage = data.interrupt.message || 'Additional information is required.';
            const interruptContent = `⚠️ **I need some information before I can continue**\n\n${interruptMessage}\n\n${questionsText}\n\n_Please provide the answers and try again._`;
            
            // Update local state
            updateChatMessage(assistantMessageId, {
              content: interruptContent,
              status: 'pending',
            });
            
            // Persist to backend
            chatApi.update(assistantMessageId, {
              content: interruptContent,
              status: 'pending',
            }).catch(console.error);
            
            // Store the pending interrupt for processing user's response
            const interruptQuestions: InterruptQuestion[] = questions.map((q, i) => {
              if (typeof q === 'string') {
                return {
                  id: `q-${i}`,
                  dataSourceId: 'system',
                  dataSourceName: 'System',
                  type: 'other' as const,
                  question: q,
                  required: true,
                };
              }
              return {
                id: q.id || `q-${i}`,
                dataSourceId: q.dataSourceId || 'system',
                dataSourceName: q.dataSourceName || 'System',
                type: (q.type as 'base_url' | 'dynamic_param' | 'confirmation' | 'other') || 'other',
                paramName: q.paramName,
                question: q.question || 'Please provide more information',
                helpText: q.helpText,
                required: q.required ?? true,
              };
            });
            
            setPendingInterrupt({
              questions: interruptQuestions,
              message: interruptMessage,
              timestamp: new Date(),
            });
            
            // Update progress to show interruption
            const currentProgress = useStore.getState().generationProgress;
            if (currentProgress) {
              addDebugLog({
                type: 'event',
                label: 'INTERRUPTED',
                content: JSON.stringify(data.interrupt, null, 2),
              });
              
              setGenerationProgress({
                ...currentProgress,
                isComplete: true,
                currentThinking: 'Waiting for user input...',
              });
            }
            
            setIsGenerating(false);
            toast.warning('Generation paused - please provide the requested information');
          },
        }
      );
      
      // Stream has ended - ensure isGenerating is false as a fallback
      // This handles cases where the done event might not be parsed correctly
      console.log('[ChatInterface] Stream ended, checking if still generating...');
      const stillGenerating = useStore.getState().isGenerating;
      if (stillGenerating) {
        console.warn('[ChatInterface] Stream ended but still in generating state - forcing reset');
        setIsGenerating(false);
        
        // Also mark progress as complete
        const progress = useStore.getState().generationProgress;
        if (progress && !progress.isComplete) {
          setGenerationProgress({
            ...progress,
            isComplete: true,
            currentThinking: 'Generation completed',
          });
        }
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('[Generation Catch Error]', errorMessage);
      
      // ALWAYS format the error for clean display
      const errorInfo = formatErrorForDisplay(errorMessage);
      
      // User-friendly content for chat bubble
      const userFriendlyContent = `❌ **${errorInfo.title}**\n\n${errorInfo.summary}${errorInfo.file ? `\n\n📁 \`${errorInfo.file}${errorInfo.line ? `:${errorInfo.line}` : ''}\`` : ''}`;
      
      // Update local state with user-friendly message
      updateChatMessage(assistantMessageId, {
        content: userFriendlyContent,
        status: 'failed',
      });
      
      // Persist to backend with user-friendly message
      chatApi.update(assistantMessageId, {
        content: userFriendlyContent,
        status: 'failed',
      }).catch(console.error);
      
      // Keep the progress state for debugging - don't set to null
      const cleanFullError = stripAnsiCodes(errorMessage);
      const currentProgress = useStore.getState().generationProgress;
      if (currentProgress) {
        addDebugLog({
          type: 'event',
          label: 'CONNECTION ERROR',
          content: cleanFullError,
        });
        setGenerationProgress({
          ...currentProgress,
          error: cleanFullError,
          isComplete: true,
        });
      }
      
      setIsGenerating(false);
      toast.error(`${errorInfo.title}: ${errorInfo.summary}`);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const renderMessage = (message: ChatMessage) => {
    const isUser = message.role === 'user';
    const isGeneratingThis = message.status === 'generating' && message.generationId === generationProgress?.generationId;
    const isFailed = message.status === 'failed';
    const isCompleted = message.status === 'completed';
    const isPending = message.status === 'pending';
    
    // Show progress for this specific message (either while generating OR after completion/failure)
    const showProgress = message.generationId === generationProgress?.generationId && generationProgress;
    
    return (
      <div
        key={message.id}
        className={`flex gap-3 ${isUser ? 'flex-row-reverse' : ''}`}
      >
        {/* Avatar */}
        <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
          isUser ? 'bg-primary text-primary-foreground' : 
          isFailed ? 'bg-destructive/20' : 
          isPending ? 'bg-amber-500/20' : 'bg-muted'
        }`}>
          {isUser ? <User className="h-4 w-4" /> : 
           isPending ? <AlertTriangle className="h-4 w-4 text-amber-500" /> :
           <BotIcon className="h-4 w-4" />}
        </div>

        {/* Message content */}
        <div className={`flex-1 max-w-[85%] min-w-0 ${isUser ? 'text-right' : ''}`}>
          {/* User message bubble */}
          {isUser ? (
            <div className="inline-block rounded-2xl px-4 py-2.5 bg-primary text-primary-foreground shadow-sm max-w-full">
              <p className="text-sm whitespace-pre-wrap break-words overflow-hidden">{cleanMessageContent(message.content)}</p>
            </div>
          ) : (
            /* Assistant message - always show content and progress */
            <div className="space-y-3 max-w-full">
              {/* Show generation progress component if this message has generation progress */}
              {showProgress && (
                <GenerationProgress />
              )}
              
              {/* Always show the message content (including error messages) */}
              {message.content && (
                <div className={`rounded-2xl px-4 py-2.5 max-w-full overflow-hidden ${
                  isFailed ? 'bg-destructive/10 border border-destructive/20' : 
                  isPending ? 'bg-amber-500/10 border border-amber-500/20' :
                  'bg-muted'
                }`}>
                  <div className={`text-sm prose prose-sm dark:prose-invert max-w-none break-words overflow-hidden [overflow-wrap:anywhere] ${
                    isFailed ? 'text-destructive' : 
                    isPending ? 'text-amber-700 dark:text-amber-300' : ''
                  }`}>
                    <ReactMarkdown
                      components={{
                        // Style links
                        a: ({ children, ...props }) => (
                          <a className="text-primary hover:underline break-all" {...props}>{children}</a>
                        ),
                        // Style code blocks - with scrolling for long content
                        code: ({ children, ...props }) => (
                          <code className="bg-muted/50 px-1.5 py-0.5 rounded text-xs break-all" {...props}>{children}</code>
                        ),
                        // Style pre blocks (code blocks) - scrollable
                        pre: ({ children }) => (
                          <pre className="bg-muted/50 p-2 rounded text-xs overflow-x-auto max-w-full mb-2">{children}</pre>
                        ),
                        // Style paragraphs
                        p: ({ children }) => (
                          <p className="mb-2 last:mb-0 break-words">{children}</p>
                        ),
                        // Style lists
                        ul: ({ children }) => (
                          <ul className="list-disc list-inside mb-2 space-y-1">{children}</ul>
                        ),
                        ol: ({ children }) => (
                          <ol className="list-decimal list-inside mb-2 space-y-1">{children}</ol>
                        ),
                        // Style headings
                        h1: ({ children }) => (
                          <h1 className="text-lg font-bold mb-2">{children}</h1>
                        ),
                        h2: ({ children }) => (
                          <h2 className="text-base font-semibold mb-2">{children}</h2>
                        ),
                        h3: ({ children }) => (
                          <h3 className="text-sm font-semibold mb-1">{children}</h3>
                        ),
                        // Style strong/bold
                        strong: ({ children }) => (
                          <strong className="font-semibold">{children}</strong>
                        ),
                        // Style emphasis/italic
                        em: ({ children }) => (
                          <em className="italic text-muted-foreground">{children}</em>
                        ),
                      }}
                    >
                      {/* Clean up error messages and strip ANSI codes for clean display */}
                      {cleanMessageContent(message.content)}
                    </ReactMarkdown>
                  </div>
                </div>
              )}
              
              {/* Status indicator */}
              {message.status && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {message.status === 'generating' && (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Generating...</span>
                    </>
                  )}
                  {isCompleted && (
                    <>
                      <Check className="h-3 w-3 text-green-500" />
                      <span>Completed</span>
                    </>
                  )}
                  {isFailed && (
                    <>
                      <X className="h-3 w-3 text-destructive" />
                      <span>Failed - See details above</span>
                    </>
                  )}
                  {isPending && (
                    <>
                      <AlertTriangle className="h-3 w-3 text-amber-500" />
                      <span>Waiting for your input</span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Data source selector - shows selected sources as tags */}
      <div className="flex-shrink-0 p-3 border-b bg-muted/30">
        <div className="flex items-center gap-2 flex-wrap min-h-[28px]">
          {/* Selected sources/automations as removable tags */}
          {selectedItems.length > 0 ? (
            <>
              {selectedItems.map((item) => {
                // Use Workflow icon for automations, otherwise use the type icon
                const Icon = item.isAutomation ? Workflow : typeIcons[item.type];
                return (
                  <Badge
                    key={item.key}
                    variant="secondary"
                    className={`gap-1.5 text-xs py-1 px-2 hover:bg-primary/15 ${
                      item.isAutomation 
                        ? 'bg-violet-500/10 border-violet-500/20 text-violet-700 dark:text-violet-300'
                        : 'bg-primary/10 border-primary/20 text-primary'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{item.name}</span>
                    <button
                      onClick={() => !isGenerating && onRemoveDataSource(item.key)}
                      disabled={isGenerating}
                      className="ml-1 hover:bg-primary/20 rounded-full p-0.5 -mr-1"
                      title={item.isAutomation ? 'Remove automation' : 'Remove data source'}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                );
              })}
            </>
          ) : null}
          
          {/* Add source button - opens data sources drawer */}
          <Badge
            variant="outline"
            className="gap-1 text-xs py-1 px-2 cursor-pointer hover:bg-muted border-dashed"
            onClick={onOpenDataSources}
          >
            <Plus className="h-3 w-3" />
            {selectedItems.length === 0 ? 'Add data sources' : 'Add more'}
          </Badge>
        </div>
      </div>

      {/* Messages area - fixed height with internal scroll */}
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="p-4 space-y-4">
          {chatMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full min-h-[300px] text-center">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Sparkles className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-semibold mb-2">Start building</h3>
              <p className="text-sm text-muted-foreground max-w-sm">
                Describe what you want to build and I&apos;ll generate the UI code for you.
                {availableSources.length === 0 && (
                  <span className="block mt-1 text-xs">
                    No data sources connected - you can still build static UIs!
                  </span>
                )}
              </p>
              <div className="mt-4 space-y-2 text-xs text-muted-foreground w-full max-w-sm">
                <p>Try something like:</p>
                <div className="space-y-1">
                  {availableSources.length > 0 ? (
                    <>
                      <button 
                        className="block w-full text-left px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 transition"
                        onClick={() => setInput('Create a dashboard showing all cocktails with search and filters')}
                        disabled={isGenerating}
                      >
                        &quot;Create a dashboard showing all cocktails with search and filters&quot;
                      </button>
                      <button 
                        className="block w-full text-left px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 transition"
                        onClick={() => setInput('Build a table with pagination showing all data')}
                        disabled={isGenerating}
                      >
                        &quot;Build a table with pagination showing all data&quot;
                      </button>
                    </>
                  ) : (
                    <>
                      <button 
                        className="block w-full text-left px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 transition"
                        onClick={() => setInput('Create a beautiful landing page with hero section, features, and pricing')}
                        disabled={isGenerating}
                      >
                        &quot;Create a beautiful landing page with hero, features, and pricing&quot;
                      </button>
                      <button 
                        className="block w-full text-left px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 transition"
                        onClick={() => setInput('Build a contact form with name, email, and message fields')}
                        disabled={isGenerating}
                      >
                        &quot;Build a contact form with name, email, and message fields&quot;
                      </button>
                      <button 
                        className="block w-full text-left px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 transition"
                        onClick={() => setInput('Create a modern navigation header with logo and menu items')}
                        disabled={isGenerating}
                      >
                        &quot;Create a modern navigation header with logo and menu items&quot;
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            chatMessages.map(renderMessage)
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input area */}
      <div className="flex-shrink-0 p-4 border-t bg-background">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <div className="flex-1 relative">
            <Textarea
              ref={textareaRef}
              placeholder={availableSources.length > 0 
                ? "Describe what you want to build..." 
                : "Describe the UI you want to create (no data sources - static UI)..."
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              className="min-h-[44px] max-h-32 resize-none pr-12"
              disabled={isGenerating}
            />
          </div>
          <Button 
            type="submit" 
            size="icon"
            disabled={isGenerating || !input.trim()}
            className="h-11 w-11 rounded-xl"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </form>
        <p className="text-xs text-muted-foreground mt-2 text-center">
          Press Enter to send, Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}
