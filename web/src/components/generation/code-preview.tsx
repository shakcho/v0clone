'use client';

import { useState, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import type { Generation, GeneratedFile } from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  FileCode,
  FileJson,
  Folder,
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';

interface CodePreviewProps {
  generation: Generation | null;
}

export function CodePreview({ generation }: CodePreviewProps) {
  const { selectedFile, setSelectedFile } = useStore();
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);

  // Auto-select first file
  useEffect(() => {
    if (generation?.generatedCode?.files?.length && !selectedFile) {
      setSelectedFile(generation.generatedCode.files[0].path);
    }
  }, [generation, selectedFile, setSelectedFile]);

  if (!generation) {
    return (
      <Card className="h-full">
        <CardContent className="flex items-center justify-center h-full text-muted-foreground">
          Generate code to see the preview
        </CardContent>
      </Card>
    );
  }

  if (generation.status === 'generating') {
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-yellow-500 animate-pulse" />
            Generating...
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-32 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (generation.status === 'failed') {
    return (
      <Card className="h-full border-destructive">
        <CardContent className="flex items-center justify-center h-full text-destructive">
          Generation failed. Please try again.
        </CardContent>
      </Card>
    );
  }

  const { files } = generation.generatedCode;
  const fileTree = buildFileTree(files);
  const currentFile = files.find((f) => f.path === selectedFile);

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

  const copyToClipboard = async () => {
    if (currentFile) {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      toast.success('Copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const getLanguage = (path: string): string => {
    if (path.endsWith('.tsx') || path.endsWith('.ts')) return 'typescript';
    if (path.endsWith('.jsx') || path.endsWith('.js')) return 'javascript';
    if (path.endsWith('.css')) return 'css';
    if (path.endsWith('.json')) return 'json';
    return 'plaintext';
  };

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="pb-2 flex-shrink-0">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">
            Generated Code
            <Badge variant="outline" className="ml-2 text-xs">
              v{generation.version}
            </Badge>
          </CardTitle>
          <Badge variant="secondary" className="text-xs">
            {files.length} files
          </Badge>
        </div>
      </CardHeader>

      <Tabs defaultValue="code" className="flex-1 flex flex-col min-h-0">
        <div className="px-4">
          <TabsList className="w-full justify-start">
            <TabsTrigger value="code">Code</TabsTrigger>
            <TabsTrigger value="dependencies">Dependencies</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="code" className="flex-1 flex min-h-0 m-0 p-0">
          <div className="flex flex-1 min-h-0">
            {/* File tree */}
            <div className="w-56 border-r flex-shrink-0">
              <ScrollArea className="h-full">
                <div className="p-2">
                  {renderFileTree(fileTree, '', expandedFolders, toggleFolder, selectedFile, setSelectedFile)}
                </div>
              </ScrollArea>
            </div>

            {/* Code editor */}
            <div className="flex-1 flex flex-col min-h-0">
              {currentFile && (
                <>
                  <div className="flex items-center justify-between px-4 py-2 border-b bg-muted/50">
                    <span className="text-sm font-mono text-muted-foreground">
                      {currentFile.path}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={copyToClipboard}
                    >
                      {copied ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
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
                        fontSize: 13,
                        lineNumbers: 'on',
                        scrollBeyondLastLine: false,
                        wordWrap: 'on',
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="dependencies" className="flex-1 m-0 p-4">
          <ScrollArea className="h-full">
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-medium mb-2">Dependencies</h4>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(generation.generatedCode.dependencies || {}).map(
                    ([name, version]) => (
                      <Badge key={name} variant="secondary">
                        {name}@{version}
                      </Badge>
                    )
                  )}
                  {Object.keys(generation.generatedCode.dependencies || {}).length === 0 && (
                    <p className="text-sm text-muted-foreground">No additional dependencies</p>
                  )}
                </div>
              </div>

              <div>
                <h4 className="text-sm font-medium mb-2">Dev Dependencies</h4>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(generation.generatedCode.devDependencies || {}).map(
                    ([name, version]) => (
                      <Badge key={name} variant="outline">
                        {name}@{version}
                      </Badge>
                    )
                  )}
                  {Object.keys(generation.generatedCode.devDependencies || {}).length === 0 && (
                    <p className="text-sm text-muted-foreground">No additional dev dependencies</p>
                  )}
                </div>
              </div>
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </Card>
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
    // Folders first, then files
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
            className="flex items-center gap-1 w-full px-2 py-1 text-sm hover:bg-muted rounded text-left"
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            )}
            <Folder className="h-4 w-4 text-blue-500" />
            <span>{node.name}</span>
          </button>
          {isExpanded && node.children && (
            <div className="ml-4">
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
        className={`flex items-center gap-1 w-full px-2 py-1 text-sm rounded text-left ${
          isSelected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'
        }`}
      >
        <span className="w-4" />
        <Icon className="h-4 w-4 text-muted-foreground" />
        <span className="truncate">{node.name}</span>
      </button>
    );
  });
}

