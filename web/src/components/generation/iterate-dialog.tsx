'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { generationsApi, type Generation } from '@/lib/api';
import { useStore } from '@/lib/store';
import { MessageSquarePlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface IterateDialogProps {
  generation: Generation;
}

export function IterateDialog({ generation }: IterateDialogProps) {
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { addGeneration, setCurrentGeneration, setIsGenerating } = useStore();

  const handleIterate = async () => {
    if (!feedback.trim()) {
      toast.error('Please provide feedback');
      return;
    }

    setIsLoading(true);
    try {
      const { generation: newGen } = await generationsApi.iterate(generation.id, feedback.trim());
      addGeneration(newGen);
      setCurrentGeneration(newGen);
      setIsGenerating(true);
      setOpen(false);
      setFeedback('');
      toast.success('Iteration started');

      // Poll for completion
      pollGeneration(newGen.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to iterate');
    } finally {
      setIsLoading(false);
    }
  };

  const pollGeneration = async (id: string) => {
    const poll = async () => {
      try {
        const { generation: gen } = await generationsApi.get(id);
        
        if (gen.status === 'completed') {
          setCurrentGeneration(gen);
          setIsGenerating(false);
          toast.success('Iteration completed!');
          return;
        }
        
        if (gen.status === 'failed') {
          setIsGenerating(false);
          toast.error('Iteration failed');
          return;
        }

        setTimeout(poll, 2000);
      } catch {
        setIsGenerating(false);
        toast.error('Failed to check iteration status');
      }
    };

    poll();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <MessageSquarePlus className="mr-2 h-4 w-4" />
          Iterate
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Iterate on v{generation.version}</DialogTitle>
          <DialogDescription>
            Provide feedback to improve the generated code. A new version will be created.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="p-3 rounded-lg bg-muted text-sm">
            <p className="font-medium mb-1">Original prompt:</p>
            <p className="text-muted-foreground line-clamp-3">{generation.prompt}</p>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Your feedback</label>
            <Textarea
              placeholder="e.g., 'Add pagination to the table', 'Change the color scheme to dark mode', 'Add a search filter'"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={4}
              className="resize-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleIterate} disabled={isLoading}>
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Generate New Version
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

