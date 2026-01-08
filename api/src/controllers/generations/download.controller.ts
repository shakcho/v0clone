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

// Files to exclude from the template when creating the zip
const EXCLUDED_FILES = [
  'node_modules',
  '.next',
  'package-lock.json',
  // Error reporting components are only for development preview
  'components/error-boundary.tsx',
  'components/error-reporter.tsx',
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

    const projectName = generation.generated_code.projectName || 'generated-app';
    const filename = `${projectName}-v${generation.version}.zip`;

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
        console.error('Archive error:', err);
      });

      // Pipe archive data to the stream
      archive.on('data', async (chunk) => {
        await streamWriter.write(chunk);
      });

      // Get template directory path
      const templateDir = path.join(process.cwd(), 'preview-template');

      // Add template files (excluding node_modules and error components)
      await addTemplateFiles(archive, templateDir, '');

      // Add generated files (overwriting template files where applicable)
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
      packageJson.name = projectName.toLowerCase().replace(/[^a-z0-9-]/g, '-');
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
    console.error('Download error:', error);
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to create download' 
    }, 500);
  }
}

/**
 * Recursively add template files to the archive
 */
async function addTemplateFiles(
  archive: archiver.Archiver, 
  dir: string, 
  relativePath: string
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
      await addTemplateFiles(archive, fullPath, entryRelativePath);
    } else {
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

