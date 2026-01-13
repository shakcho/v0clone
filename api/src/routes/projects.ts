import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { supabase } from '../db/client';
import { logger } from '../lib/logger';
import type { Project, DesignSystem } from '../types';

const projects = new Hono();
const log = logger.child({ scope: 'projects-route' });

// Validation schemas
const createProjectSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  designSystem: z.enum(['shadcn', 'custom']).default('shadcn'),
  designSystemConfig: z.record(z.unknown()).optional(),
});

const updateProjectSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  designSystem: z.enum(['shadcn', 'custom']).optional(),
  designSystemConfig: z.record(z.unknown()).optional(),
  // Selection keys can be:
  // - Simple: "dataSourceId" (UUID)
  // - Composite: "dataSourceId:automationId" (for Kognitos automations)
  selectedDataSources: z.array(z.string().min(1)).optional(),
});

// Helper to format project
function formatProject(p: Record<string, unknown>): Project {
  return {
    id: String(p.id),
    name: String(p.name),
    description: p.description ? String(p.description) : undefined,
    designSystem: (p.design_system as DesignSystem) || 'shadcn',
    selectedDataSources: (p.selected_data_sources as string[]) || [],
    createdAt: String(p.created_at),
    updatedAt: String(p.updated_at),
  };
}

// List all projects
projects.get('/', async (c) => {
  log.debug('Listing projects');
  
  const result = await supabase
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (result.error) {
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  const data = result.data as Record<string, unknown>[] | null;
  
  if (!data) {
    log.debug('No projects found');
    return c.json({ projects: [] }, 200);
  }

  const formattedProjects = data.map(formatProject);
  log.debug({ count: formattedProjects.length }, 'Projects retrieved');
  
  return c.json({ projects: formattedProjects }, 200);
});

// Get single project
projects.get('/:id', async (c) => {
  const id = c.req.param('id');
  log.debug({ id }, 'Getting project');

  const result = await supabase
    .from('projects')
    .select('*')
    .eq('id', id)
    .single();

  if (result.error) {
    if (result.error.code === 'PGRST116') {
      return c.json({ error: 'Project not found' }, 404);
    }
    log.error({ err: result.error, id }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  if (!result.data) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const project = formatProject(result.data as Record<string, unknown>);
  return c.json({ project }, 200);
});

// Create project
projects.post('/', zValidator('json', createProjectSchema), async (c) => {
  const body = c.req.valid('json');
  log.debug({ name: body.name }, 'Creating project');

  const result = await supabase
    .from('projects')
    .insert({
      name: body.name,
      description: body.description,
      design_system: body.designSystem,
      design_system_config: body.designSystemConfig,
    })
    .select()
    .single();

  if (result.error) {
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  if (!result.data) {
    return c.json({ error: 'Failed to create project' }, 500);
  }

  const project = formatProject(result.data as Record<string, unknown>);
  log.info({ id: project.id, name: project.name }, 'Project created');
  return c.json({ project }, 201);
});

// Update project
projects.patch('/:id', zValidator('json', updateProjectSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const updateData: Record<string, unknown> = {};
  if (body.name !== undefined) updateData.name = body.name;
  if (body.description !== undefined) updateData.description = body.description;
  if (body.designSystem !== undefined) updateData.design_system = body.designSystem;
  if (body.designSystemConfig !== undefined) updateData.design_system_config = body.designSystemConfig;
  if (body.selectedDataSources !== undefined) updateData.selected_data_sources = body.selectedDataSources;

  const result = await supabase
    .from('projects')
    .update(updateData)
    .eq('id', id)
    .select()
    .single();

  if (result.error) {
    if (result.error.code === 'PGRST116') {
      return c.json({ error: 'Project not found' }, 404);
    }
    log.error({ err: result.error, id }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  if (!result.data) {
    return c.json({ error: 'Project not found' }, 404);
  }

  const project = formatProject(result.data as Record<string, unknown>);
  return c.json({ project }, 200);
});

// Delete project
projects.delete('/:id', async (c) => {
  const id = c.req.param('id');

  const result = await supabase
    .from('projects')
    .delete()
    .eq('id', id);

  if (result.error) {
    log.error({ err: result.error, id }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  log.info({ id }, 'Project deleted');
  return c.json({ success: true }, 200);
});

export default projects;
