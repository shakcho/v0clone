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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { deploymentsApi, previewApi, type Generation } from '@/lib/api';
import { useStore } from '@/lib/store';
import { Rocket, Play, Loader2, ExternalLink, Eye } from 'lucide-react';
import { toast } from 'sonner';

interface DeployButtonProps {
  generation: Generation;
}

export function DeployButton({ generation }: DeployButtonProps) {
  const [deployOpen, setDeployOpen] = useState(false);
  const [vercelToken, setVercelToken] = useState('');
  const [isDeploying, setIsDeploying] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const { addDeployment, previewUrl, setPreviewUrl } = useStore();

  const handleDeploy = async () => {
    if (!vercelToken.trim()) {
      toast.error('Please enter your Vercel token');
      return;
    }

    setIsDeploying(true);
    try {
      const { deployment } = await deploymentsApi.create(generation.id, vercelToken);
      addDeployment(deployment);
      toast.success('Deployment started');
      setDeployOpen(false);

      // Poll for completion
      pollDeployment(deployment.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to deploy');
    } finally {
      setIsDeploying(false);
    }
  };

  const pollDeployment = async (id: string) => {
    const poll = async () => {
      try {
        const { deployment } = await deploymentsApi.get(id);
        
        if (deployment.status === 'ready' && deployment.url) {
          toast.success(
            <div className="flex items-center gap-2">
              <span>Deployed successfully!</span>
              <a
                href={deployment.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                View
              </a>
            </div>
          );
          return;
        }
        
        if (deployment.status === 'error') {
          toast.error('Deployment failed');
          return;
        }

        setTimeout(poll, 3000);
      } catch {
        toast.error('Failed to check deployment status');
      }
    };

    poll();
  };

  const handlePreview = async () => {
    setIsPreviewing(true);
    try {
      const { session } = await previewApi.start(generation.id);
      if (session.url) {
        setPreviewUrl(session.url);
        toast.success('Preview server started');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to start preview');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleStopPreview = async () => {
    try {
      await previewApi.stop(generation.id);
      setPreviewUrl(null);
      toast.success('Preview server stopped');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to stop preview');
    }
  };

  if (generation.status !== 'completed') {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      {previewUrl ? (
        <>
          <Button variant="outline" size="sm" asChild>
            <a href={previewUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="mr-2 h-4 w-4" />
              Open Preview
            </a>
          </Button>
          <Button variant="ghost" size="sm" onClick={handleStopPreview}>
            Stop
          </Button>
        </>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={handlePreview}
          disabled={isPreviewing}
        >
          {isPreviewing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Eye className="mr-2 h-4 w-4" />
          )}
          Preview
        </Button>
      )}

      <Dialog open={deployOpen} onOpenChange={setDeployOpen}>
        <DialogTrigger asChild>
          <Button size="sm">
            <Rocket className="mr-2 h-4 w-4" />
            Deploy
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deploy to Vercel</DialogTitle>
            <DialogDescription>
              Deploy version {generation.version} to Vercel. You&apos;ll need a Vercel access token.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center gap-2 p-3 rounded-lg bg-muted">
              <Badge variant="secondary">v{generation.version}</Badge>
              <span className="text-sm text-muted-foreground">
                {generation.generatedCode.files.length} files
              </span>
            </div>

            <div className="space-y-2">
              <Label htmlFor="vercelToken">Vercel Access Token</Label>
              <Input
                id="vercelToken"
                type="password"
                placeholder="Your Vercel access token"
                value={vercelToken}
                onChange={(e) => setVercelToken(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Get your token from{' '}
                <a
                  href="https://vercel.com/account/tokens"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  Vercel Settings
                </a>
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeployOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleDeploy} disabled={isDeploying}>
                {isDeploying && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Deploy
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

