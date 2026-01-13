'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { generationsApi, type DataSource } from '@/lib/api';
import { useStore } from '@/lib/store';
import { Sparkles, Loader2, Database, Globe, GitBranch, Bot } from 'lucide-react';
import { toast } from 'sonner';

const typeIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  postgresql: Database,
  rest: Globe,
  graphql: GitBranch,
  kognitos: Bot,
};

interface PromptInputProps {
  projectId: string;
  dataSources: DataSource[];
}

export function PromptInput({ projectId, dataSources }: PromptInputProps) {
  const [prompt, setPrompt] = useState('');
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const { addGeneration, setCurrentGeneration, isGenerating, setIsGenerating } = useStore();

  const availableSources = dataSources.filter((ds) => ds.schema);

  const toggleSource = (id: string) => {
    setSelectedSources((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error('Please enter a prompt');
      return;
    }

    // Data sources are managed at the project level - backend fetches them
    setIsGenerating(true);
    try {
      const { generation } = await generationsApi.create({
        projectId,
        prompt: prompt.trim(),
      });

      addGeneration(generation);
      setCurrentGeneration(generation);
      toast.success('Generation started');

      // Poll for completion
      pollGeneration(generation.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to start generation');
      setIsGenerating(false);
    }
  };

  const pollGeneration = async (id: string) => {
    const poll = async () => {
      try {
        const { generation } = await generationsApi.get(id);
        
        if (generation.status === 'completed') {
          setCurrentGeneration(generation);
          setIsGenerating(false);
          toast.success('Generation completed!');
          return;
        }
        
        if (generation.status === 'failed') {
          setIsGenerating(false);
          toast.error('Generation failed');
          return;
        }

        // Continue polling
        setTimeout(poll, 2000);
      } catch (error) {
        setIsGenerating(false);
        toast.error('Failed to check generation status');
      }
    };

    poll();
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <div className="space-y-2">
          <label className="text-sm font-medium">
            Data Sources <span className="text-muted-foreground font-normal">(optional)</span>
          </label>
          <div className="flex flex-wrap gap-2">
            {availableSources.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No data sources connected. You can still build static UIs without data.
              </p>
            ) : (
              availableSources.map((ds) => {
                const Icon = typeIcons[ds.type];
                const isSelected = selectedSources.includes(ds.id);
                return (
                  <Badge
                    key={ds.id}
                    variant={isSelected ? 'default' : 'outline'}
                    className="cursor-pointer gap-1 py-1.5"
                    onClick={() => toggleSource(ds.id)}
                  >
                    <Icon className="h-3 w-3" />
                    {ds.name}
                  </Badge>
                );
              })
            )}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Prompt</label>
          <Textarea
            placeholder="Describe what you want to build... e.g., 'Create a dashboard showing all users with their orders in a table, with filters for status and date range'"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
            className="resize-none"
            disabled={isGenerating}
          />
        </div>

        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {selectedSources.length > 0 
              ? `${selectedSources.length} data source${selectedSources.length !== 1 ? 's' : ''} selected`
              : 'No data sources (static UI)'
            }
          </p>
          <Button
            onClick={handleGenerate}
            disabled={isGenerating || !prompt.trim()}
          >
            {isGenerating ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Sparkles className="mr-2 h-4 w-4" />
                Generate UI
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

