import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { supabase } from '../db/client';
import { logger } from '../lib/logger';
import type { Deployment, DeploymentStatus, GeneratedCode } from '../types';

const log = logger.child({ scope: 'deployments-route' });

const deployments = new Hono();

// Validation schemas
const deploySchema = z.object({
  generationId: z.string().uuid(),
  vercelToken: z.string().optional(),
});

// List deployments for a project
deployments.get('/', async (c) => {
  const projectId = c.req.query('projectId');

  if (!projectId) {
    return c.json({ error: 'projectId is required' }, 400);
  }

  const { data, error } = await supabase
    .from('deployments')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) {
    return c.json({ error: error.message }, 500);
  }

  const deps: Deployment[] = data.map(formatDeployment);
  return c.json({ deployments: deps });
});

// Get single deployment
deployments.get('/:id', async (c) => {
  const id = c.req.param('id');

  const { data, error } = await supabase
    .from('deployments')
    .select('*')
    .eq('id', id)
    .single();

  if (error) {
    if (error.code === 'PGRST116') {
      return c.json({ error: 'Deployment not found' }, 404);
    }
    return c.json({ error: error.message }, 500);
  }

  return c.json({ deployment: formatDeployment(data) });
});

// Create deployment (deploy to Vercel)
deployments.post('/', zValidator('json', deploySchema), async (c) => {
  const body = c.req.valid('json');
  const vercelToken = body.vercelToken || process.env.VERCEL_TOKEN;

  if (!vercelToken) {
    return c.json({ error: 'Vercel token is required' }, 400);
  }

  // Get generation
  const { data: generation, error: genError } = await supabase
    .from('generations')
    .select('*')
    .eq('id', body.generationId)
    .single();

  if (genError) {
    if (genError.code === 'PGRST116') {
      return c.json({ error: 'Generation not found' }, 404);
    }
    return c.json({ error: genError.message }, 500);
  }

  if (generation.status !== 'completed') {
    return c.json({ error: 'Can only deploy completed generations' }, 400);
  }

  // Create deployment record
  const { data: deployment, error: insertError } = await supabase
    .from('deployments')
    .insert({
      generation_id: body.generationId,
      project_id: generation.project_id,
      status: 'pending',
    })
    .select()
    .single();

  if (insertError) {
    return c.json({ error: insertError.message }, 500);
  }

  // Start deployment in background
  deployToVercel(
    deployment.id,
    generation.generated_code as GeneratedCode,
    vercelToken
  );

  return c.json({ deployment: formatDeployment(deployment) }, 201);
});

// Cancel deployment
deployments.post('/:id/cancel', async (c) => {
  const id = c.req.param('id');

  const { data, error } = await supabase
    .from('deployments')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .eq('status', 'pending')
    .select()
    .single();

  if (error) {
    if (error.code === 'PGRST116') {
      return c.json({ error: 'Deployment not found or not in pending state' }, 404);
    }
    return c.json({ error: error.message }, 500);
  }

  return c.json({ deployment: formatDeployment(data) });
});

// Deploy to Vercel
async function deployToVercel(
  deploymentId: string,
  generatedCode: GeneratedCode,
  vercelToken: string
) {
  try {
    // Update status to building
    await supabase
      .from('deployments')
      .update({ status: 'building' })
      .eq('id', deploymentId);

    // Prepare files for Vercel deployment
    const files = prepareFilesForVercel(generatedCode);

    // Create deployment via Vercel API
    const response = await fetch('https://api.vercel.com/v13/deployments', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${vercelToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: `v0-gen-${deploymentId.slice(0, 8)}`,
        files,
        projectSettings: {
          framework: 'nextjs',
        },
        target: 'production',
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error?.message || 'Vercel deployment failed');
    }

    const vercelDeployment = await response.json();

    // Update deployment record
    await supabase
      .from('deployments')
      .update({
        status: 'ready',
        url: vercelDeployment.url ? `https://${vercelDeployment.url}` : null,
        vercel_project_id: vercelDeployment.projectId,
        vercel_deployment_id: vercelDeployment.id,
      })
      .eq('id', deploymentId);

  } catch (error) {
    log.error({ err: error }, 'Vercel deployment failed');
    await supabase
      .from('deployments')
      .update({
        status: 'error',
      })
      .eq('id', deploymentId);
  }
}

// Prepare files for Vercel deployment format
function prepareFilesForVercel(generatedCode: GeneratedCode): Array<{ file: string; data: string }> {
  const files: Array<{ file: string; data: string }> = [];

  // Add generated files
  for (const file of generatedCode.files) {
    files.push({
      file: file.path.startsWith('/') ? file.path.slice(1) : file.path,
      data: Buffer.from(file.content).toString('base64'),
    });
  }

  // Add package.json
  const packageJson = {
    name: 'v0-generated-app',
    version: '0.1.0',
    private: true,
    scripts: {
      dev: 'next dev',
      build: 'next build',
      start: 'next start',
      lint: 'next lint',
    },
    dependencies: {
      next: '^14.0.0',
      react: '^18.2.0',
      'react-dom': '^18.2.0',
      ...generatedCode.dependencies,
    },
    devDependencies: {
      '@types/node': '^20.0.0',
      '@types/react': '^18.2.0',
      '@types/react-dom': '^18.2.0',
      typescript: '^5.0.0',
      ...generatedCode.devDependencies,
    },
  };

  files.push({
    file: 'package.json',
    data: Buffer.from(JSON.stringify(packageJson, null, 2)).toString('base64'),
  });

  // Add next.config.js
  const nextConfig = `/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
}

module.exports = nextConfig
`;

  files.push({
    file: 'next.config.js',
    data: Buffer.from(nextConfig).toString('base64'),
  });

  // Add tsconfig.json
  const tsConfig = {
    compilerOptions: {
      target: 'es5',
      lib: ['dom', 'dom.iterable', 'esnext'],
      allowJs: true,
      skipLibCheck: true,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      module: 'esnext',
      moduleResolution: 'bundler',
      resolveJsonModule: true,
      isolatedModules: true,
      jsx: 'preserve',
      incremental: true,
      plugins: [{ name: 'next' }],
      paths: {
        '@/*': ['./*'],
      },
    },
    include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'],
    exclude: ['node_modules'],
  };

  files.push({
    file: 'tsconfig.json',
    data: Buffer.from(JSON.stringify(tsConfig, null, 2)).toString('base64'),
  });

  return files;
}

// Helper function
function formatDeployment(row: Record<string, unknown>): Deployment {
  return {
    id: row.id as string,
    generationId: row.generation_id as string,
    projectId: row.project_id as string,
    status: row.status as DeploymentStatus,
    url: row.url as string | undefined,
    vercelProjectId: row.vercel_project_id as string | undefined,
    vercelDeploymentId: row.vercel_deployment_id as string | undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export default deployments;

