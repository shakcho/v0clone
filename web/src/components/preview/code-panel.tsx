'use client';

import { useState, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { generationsApi, type Generation, type GeneratedFile } from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  FileCode,
  FileJson,
  Folder,
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  Code,
  Eye,
  Loader2,
  AlertCircle,
  Package,
  Sparkles,
  FileText,
  Download,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { LivePreview } from './live-preview';
import type { PreviewError } from '@/lib/store';

interface CodePanelProps {
  onRequestFix?: (error: PreviewError) => void;
}

export function CodePanel({ onRequestFix }: CodePanelProps) {
  const { 
    currentGeneration, 
    selectedFile, 
    setSelectedFile, 
    rightPanelView, 
    setRightPanelView,
    generationProgress,
    isGenerating,
  } = useStore();

  // Debug: Log when currentGeneration changes
  useEffect(() => {
    console.log('[CodePanel] currentGeneration updated:', currentGeneration?.id, 'files:', currentGeneration?.generatedCode?.files?.length);
    console.log('[CodePanel] isGenerating:', isGenerating, 'generationProgress?.isComplete:', generationProgress?.isComplete);
  }, [currentGeneration, isGenerating, generationProgress?.isComplete]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set(['src', 'src/app', 'src/components']));
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const handleDownload = async () => {
    if (!currentGeneration?.id) return;
    
    setIsDownloading(true);
    try {
      await generationsApi.download(currentGeneration.id);
      toast.success('Project downloaded successfully!');
    } catch (error) {
      console.error('Download failed:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to download project');
    } finally {
      setIsDownloading(false);
    }
  };

  // Auto-select first file when generation changes
  useEffect(() => {
    if (currentGeneration?.generatedCode?.files?.length) {
      const firstFile = currentGeneration.generatedCode.files[0];
      if (firstFile && !selectedFile) {
        setSelectedFile(firstFile.path);
      }
    }
  }, [currentGeneration, selectedFile, setSelectedFile]);

  // Reset selected file when generation changes
  useEffect(() => {
    if (currentGeneration?.generatedCode?.files?.length) {
      setSelectedFile(currentGeneration.generatedCode.files[0].path);
      // Auto-expand folders based on file paths
      const folders = new Set<string>();
      currentGeneration.generatedCode.files.forEach(f => {
        const parts = f.path.split('/');
        let path = '';
        parts.slice(0, -1).forEach(part => {
          path = path ? `${path}/${part}` : part;
          folders.add(path);
        });
      });
      setExpandedFolders(folders);
    }
  }, [currentGeneration?.id]);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const copyToClipboard = async (content: string) => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const getLanguage = (path: string): string => {
    if (path.endsWith('.tsx') || path.endsWith('.ts')) return 'typescript';
    if (path.endsWith('.jsx') || path.endsWith('.js')) return 'javascript';
    if (path.endsWith('.css')) return 'css';
    if (path.endsWith('.json')) return 'json';
    if (path.endsWith('.md')) return 'markdown';
    return 'plaintext';
  };

  // Generating state - show progress (but NOT if generation is complete)
  if (isGenerating && generationProgress && !generationProgress.isComplete) {
    return (
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="flex-shrink-0 flex items-center justify-between px-4 py-2 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs animate-pulse">
              <Loader2 className="h-3 w-3 mr-1 animate-spin" />
              Generating v{generationProgress.version}
            </Badge>
          </div>
          <Tabs value={rightPanelView} onValueChange={(v) => setRightPanelView(v as 'code' | 'preview')}>
            <TabsList className="h-8">
              <TabsTrigger value="code" className="text-xs h-7 px-3">
                <Code className="h-3 w-3 mr-1" />
                Code
              </TabsTrigger>
              <TabsTrigger value="preview" className="text-xs h-7 px-3">
                <Eye className="h-3 w-3 mr-1" />
                Preview
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Generation progress visualization */}
        <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-6">
          <div className="relative">
            <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center">
              <Sparkles className="h-10 w-10 text-primary animate-pulse" />
            </div>
            <div className="absolute -inset-2 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
          </div>
          
          <div className="text-center space-y-2">
            <h3 className="font-semibold text-lg">Generating your UI</h3>
            {generationProgress.currentThinking && (
              <p className="text-sm text-muted-foreground animate-in fade-in duration-200">
                {generationProgress.currentThinking}
              </p>
            )}
          </div>

          {/* Files being generated */}
          {generationProgress.filesGenerated.length > 0 && (
            <div className="w-full max-w-md bg-muted/30 rounded-lg p-4">
              <p className="text-xs font-medium text-muted-foreground mb-3 flex items-center gap-1">
                <FileCode className="h-3 w-3" />
                Files being created ({generationProgress.filesGenerated.length})
              </p>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {generationProgress.filesGenerated.map((file, index) => (
                  <div
                    key={file}
                    className={cn(
                      "flex items-center gap-2 text-xs font-mono py-1 px-2 rounded",
                      "animate-in fade-in slide-in-from-left-2 duration-200",
                      index === generationProgress.filesGenerated.length - 1 && "bg-primary/10"
                    )}
                    style={{ animationDelay: `${index * 50}ms` }}
                  >
                    <FileText className="h-3 w-3 text-primary flex-shrink-0" />
                    <span className="truncate text-muted-foreground">{file}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Empty state
  if (!currentGeneration) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-muted-foreground p-8">
        <Code className="h-12 w-12 mb-4 opacity-50" />
        <h3 className="font-medium mb-2">No code yet</h3>
        <p className="text-sm text-center">
          Start a conversation to generate your UI code
        </p>
      </div>
    );
  }

  // Failed state
  if (currentGeneration.status === 'failed') {
    return (
      <div className="h-full flex flex-col items-center justify-center text-destructive p-8">
        <AlertCircle className="h-12 w-12 mb-4" />
        <h3 className="font-medium mb-2">Generation failed</h3>
        <p className="text-sm text-center">
          Something went wrong. Please try again.
        </p>
      </div>
    );
  }

  const { files, dependencies, devDependencies } = currentGeneration.generatedCode;
  const fileTree = buildFileTree(files);
  const currentFile = files.find((f) => f.path === selectedFile);

  return (
    <div className="h-full flex flex-col">
      {/* Header with view toggle */}
      <div className="flex-shrink-0 flex items-center justify-between px-4 py-2 border-b bg-muted/30">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            v{currentGeneration.version}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {files.length} files
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={handleDownload}
            disabled={isDownloading}
            title="Download as Next.js project"
          >
            {isDownloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Download
          </Button>
          <Tabs value={rightPanelView} onValueChange={(v) => setRightPanelView(v as 'code' | 'preview')}>
            <TabsList className="h-8">
              <TabsTrigger value="code" className="text-xs h-7 px-3">
                <Code className="h-3 w-3 mr-1" />
                Code
              </TabsTrigger>
              <TabsTrigger value="preview" className="text-xs h-7 px-3">
                <Eye className="h-3 w-3 mr-1" />
                Preview
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Content based on view */}
      {rightPanelView === 'code' ? (
        <div className="flex-1 flex min-h-0">
          {/* File tree sidebar */}
          <div className="w-52 border-r flex-shrink-0 bg-muted/20">
            <ScrollArea className="h-full">
              <div className="p-2">
                {renderFileTree(fileTree, '', expandedFolders, toggleFolder, selectedFile, setSelectedFile)}
              </div>
              
              {/* Dependencies section */}
              {(Object.keys(dependencies || {}).length > 0 || Object.keys(devDependencies || {}).length > 0) && (
                <div className="border-t mt-2 pt-2 px-2">
                  <div className="flex items-center gap-1 text-xs text-muted-foreground mb-2">
                    <Package className="h-3 w-3" />
                    Dependencies
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(dependencies || {}).map(([name]) => (
                      <Badge key={name} variant="secondary" className="text-[10px] py-0">
                        {name}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </ScrollArea>
          </div>

          {/* Code editor */}
          <div className="flex-1 flex flex-col min-h-0">
            {currentFile ? (
              <>
                <div className="flex items-center justify-between px-3 py-1.5 border-b bg-muted/30">
                  <span className="text-xs font-mono text-muted-foreground truncate">
                    {currentFile.path}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={() => copyToClipboard(currentFile.content)}
                  >
                    {copied ? (
                      <Check className="h-3 w-3 text-green-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </Button>
                </div>
                <div className="flex-1 min-h-0">
                  <Editor
                    height="100%"
                    language={getLanguage(currentFile.path)}
                    value={currentFile.content}
                    theme="vs-dark"
                    options={{
                      readOnly: true,
                      minimap: { enabled: false },
                      fontSize: 12,
                      lineNumbers: 'on',
                      scrollBeyondLastLine: false,
                      wordWrap: 'on',
                      padding: { top: 8 },
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-muted-foreground">
                Select a file to view
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0">
          <LivePreview 
            generatedCode={currentGeneration.generatedCode} 
            onRequestFix={onRequestFix}
          />
        </div>
      )}
    </div>
  );
}

// File tree types and helpers
interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'folder';
  children?: Record<string, FileTreeNode>;
  file?: GeneratedFile;
}

function buildFileTree(files: GeneratedFile[]): Record<string, FileTreeNode> {
  const tree: Record<string, FileTreeNode> = {};

  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let current = tree;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isFile = i === parts.length - 1;
      const currentPath = parts.slice(0, i + 1).join('/');

      if (!current[part]) {
        current[part] = {
          name: part,
          path: currentPath,
          type: isFile ? 'file' : 'folder',
          children: isFile ? undefined : {},
          file: isFile ? file : undefined,
        };
      }

      if (!isFile) {
        current = current[part].children!;
      }
    }
  }

  return tree;
}

function renderFileTree(
  tree: Record<string, FileTreeNode>,
  parentPath: string,
  expandedFolders: Set<string>,
  toggleFolder: (path: string) => void,
  selectedFile: string | null,
  setSelectedFile: (path: string) => void
): React.ReactNode {
  const entries = Object.entries(tree).sort(([, a], [, b]) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return entries.map(([, node]) => {
    if (node.type === 'folder') {
      const isExpanded = expandedFolders.has(node.path);
      return (
        <div key={node.path}>
          <button
            onClick={() => toggleFolder(node.path)}
            className="flex items-center gap-1 w-full px-1.5 py-1 text-xs hover:bg-muted rounded text-left"
          >
            {isExpanded ? (
              <ChevronDown className="h-3 w-3 text-muted-foreground flex-shrink-0" />
            ) : (
              <ChevronRight className="h-3 w-3 text-muted-foreground flex-shrink-0" />
            )}
            <Folder className="h-3 w-3 text-blue-400 flex-shrink-0" />
            <span className="truncate">{node.name}</span>
          </button>
          {isExpanded && node.children && (
            <div className="ml-3">
              {renderFileTree(
                node.children,
                node.path,
                expandedFolders,
                toggleFolder,
                selectedFile,
                setSelectedFile
              )}
            </div>
          )}
        </div>
      );
    }

    const isSelected = selectedFile === node.path;
    const Icon = node.path.endsWith('.json') ? FileJson : FileCode;

    return (
      <button
        key={node.path}
        onClick={() => setSelectedFile(node.path)}
        className={`flex items-center gap-1 w-full px-1.5 py-1 text-xs rounded text-left ${
          isSelected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'
        }`}
      >
        <span className="w-3 flex-shrink-0" />
        <Icon className="h-3 w-3 text-muted-foreground flex-shrink-0" />
        <span className="truncate">{node.name}</span>
      </button>
    );
  });
}
