/**
 * Download Controller
 * 
 * Handles downloading a generation as a complete Next.js project zip file.
 */

import { Context } from 'hono';
import { stream } from 'hono/streaming';
import archiver from 'archiver';
import fs from 'fs/promises';
import path from 'path';
import { generationRepository } from '../../services/generations';
import { supabase } from '../../db/client';
import { logger } from '../../lib/logger';

const log = logger.child({ scope: 'download-controller' });

// Files to exclude from the template when creating the zip
const EXCLUDED_FILES = [
  'node_modules',
  '.next',
  'package-lock.json',
];

// Files that should be excluded from generated code (they're in template)
const TEMPLATE_ONLY_FILES = [
  'lib/utils.ts',
  'tailwind.config.js',
  'postcss.config.js',
  'next.config.js',
  'tsconfig.json',
];

/**
 * Download a generation as a Next.js project zip file
 */
export async function downloadGeneration(c: Context) {
  const generationId = c.req.param('id');
  
  if (!generationId) {
    return c.json({ error: 'Generation ID is required' }, 400);
  }

  try {
    // Get the generation from database
    const generation = await generationRepository.getGeneration(generationId);
    
    if (!generation) {
      return c.json({ error: 'Generation not found' }, 404);
    }

    if (!generation.generated_code?.files?.length) {
      return c.json({ error: 'No generated files found' }, 400);
    }

    // Fetch the actual project name from the database
    let projectName = 'generated-app';
    if (generation.project_id) {
      const { data: project } = await supabase
        .from('projects')
        .select('name')
        .eq('id', generation.project_id)
        .single();
      
      const projectData = project as { name?: string } | null;
      if (projectData?.name) {
        projectName = projectData.name;
      }
    }
    
    // Fallback to generated code project name if no project found
    const generatedProjectName = (generation.generated_code as { projectName?: string })?.projectName;
    if (projectName === 'generated-app' && generatedProjectName) {
      projectName = generatedProjectName;
    }
    
    // Sanitize project name for filename (replace spaces and special chars)
    const safeProjectName = projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    
    const filename = `${safeProjectName}-v${generation.version}.zip`;

    // Set response headers for file download
    c.header('Content-Type', 'application/zip');
    c.header('Content-Disposition', `attachment; filename="${filename}"`);

    // Stream the zip file
    return stream(c, async (streamWriter) => {
      const archive = archiver('zip', {
        zlib: { level: 9 }, // Maximum compression
      });

      // Handle archive errors
      archive.on('error', (err) => {
        log.error({ err }, 'Archive error');
      });

      // Pipe archive data to the stream
      archive.on('data', async (chunk) => {
        await streamWriter.write(chunk);
      });

      // Get template directory path
      const templateDir = path.join(process.cwd(), 'preview-template');

      // Build a set of generated file paths (normalized) to skip from template
      const generatedFilePaths = new Set<string>();
      for (const file of generation.generated_code.files) {
        // Skip files that are template-only
        if (TEMPLATE_ONLY_FILES.some(tf => file.path.endsWith(tf))) {
          continue;
        }
        // Normalize path (remove leading ./ or /)
        const normalizedPath = file.path.replace(/^\.?\//, '');
        generatedFilePaths.add(normalizedPath);
      }

      // Add template files (excluding files that will be overwritten by generated code)
      await addTemplateFiles(archive, templateDir, '', generatedFilePaths);

      // Add generated files
      for (const file of generation.generated_code.files) {
        // Skip files that are template-only
        if (TEMPLATE_ONLY_FILES.some(tf => file.path.endsWith(tf))) {
          continue;
        }
        
        // Normalize path (remove leading ./ or /)
        const normalizedPath = file.path.replace(/^\.?\//, '');
        archive.append(file.content, { name: normalizedPath });
      }

      // Create a modified package.json with proper project name
      const packageJsonPath = path.join(templateDir, 'package.json');
      const packageJsonContent = await fs.readFile(packageJsonPath, 'utf-8');
      const packageJson = JSON.parse(packageJsonContent);
      
      // Update package.json with project name and clean scripts
      packageJson.name = safeProjectName;
      packageJson.version = `1.0.${generation.version}`;
      
      // Remove preview-specific scripts
      delete packageJson.scripts?.['preview:init'];
      delete packageJson.scripts?.['preview:update'];
      
      archive.append(JSON.stringify(packageJson, null, 2), { name: 'package.json' });

      // Add a README
      const readme = generateReadme(projectName, generation.version);
      archive.append(readme, { name: 'README.md' });

      // Finalize the archive
      await archive.finalize();
    });

  } catch (error) {
    log.error({ err: error }, 'Download error');
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to create download' 
    }, 500);
  }
}

/**
 * Recursively add template files to the archive
 * @param generatedFilePaths - Set of paths that will be overwritten by generated files (skip these)
 */
async function addTemplateFiles(
  archive: archiver.Archiver, 
  dir: string, 
  relativePath: string,
  generatedFilePaths: Set<string>
) {
  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const entryRelativePath = relativePath ? `${relativePath}/${entry.name}` : entry.name;

    // Check if this entry should be excluded
    if (EXCLUDED_FILES.some(excluded => 
      entryRelativePath === excluded || 
      entryRelativePath.startsWith(excluded + '/')
    )) {
      continue;
    }

    if (entry.isDirectory()) {
      await addTemplateFiles(archive, fullPath, entryRelativePath, generatedFilePaths);
    } else {
      // Skip if this file will be overwritten by generated code
      if (generatedFilePaths.has(entryRelativePath)) {
        continue;
      }
      
      const content = await fs.readFile(fullPath);
      archive.append(content, { name: entryRelativePath });
    }
  }
}

/**
 * Generate a README for the downloaded project
 */
function generateReadme(projectName: string, version: number): string {
  return `# ${projectName}

Generated with v0 Clone - Version ${version}

## Getting Started

1. Install dependencies:
   \`\`\`bash
   npm install
   \`\`\`

2. Run the development server:
   \`\`\`bash
   npm run dev
   \`\`\`

3. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Tech Stack

- **Framework**: Next.js 15 (App Router)
- **Styling**: Tailwind CSS
- **UI Components**: shadcn/ui
- **Language**: TypeScript

## Project Structure

\`\`\`
├── app/              # Next.js App Router pages
├── components/       # React components
│   └── ui/          # shadcn/ui components
├── lib/             # Utility functions
└── public/          # Static assets
\`\`\`

## Learn More

- [Next.js Documentation](https://nextjs.org/docs)
- [Tailwind CSS](https://tailwindcss.com)
- [shadcn/ui](https://ui.shadcn.com)
`;
}

