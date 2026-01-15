/**
 * Planning Agent Prompts
 * 
 * Prompts for the planning phase of code generation.
 */

import type { IntentClassification, EndpointAnalysisResult } from '../types';

/**
 * Build the system prompt for the planning agent
 */
export function buildPlanningSystemPrompt(intent: IntentClassification): string {
  return `You are a Planning Agent. Your job is to determine which files need to be created or updated.

## Current Intent: ${intent.intent.toUpperCase()}

${getIntentSpecificPrompt(intent)}

## CRITICAL: Template Already Has These Components and Files!

The project uses a Next.js template with shadcn/ui pre-installed. DO NOT plan to create:
- Button, Card, Input, Label, Select, Table, Tabs, Dialog, Sheet, Badge, Skeleton
- ScrollArea, Separator, Checkbox, RadioGroup, Alert, Avatar
- DropdownMenu, Popover, Progress, Slider, Switch, Textarea, Tooltip, Accordion
- Calendar, Carousel, Combobox, Command, ContextMenu
- Menubar, NavigationMenu, Breadcrumb, Pagination, Resizable
- Any file under components/ui/* - these ALREADY EXIST
- **package.json** - NEVER create or modify! The template has all dependencies pre-installed
- **app/layout.tsx** - The root layout ALREADY EXISTS with proper CSS imports and error handling. DO NOT regenerate it!

ONLY create app-specific components like:
- CocktailCard.tsx (specific to cocktail app)
- RecipeList.tsx (specific to recipe app)
- AutomationTable.tsx (specific to automation app)

Pre-installed packages (NO need to add to dependencies):
- react, react-dom (v19), next (v16)
- All @radix-ui packages (use via @/components/ui/*)
- lucide-react, recharts, date-fns, react-dropzone
- tailwindcss, class-variance-authority, clsx, tailwind-merge

IMPORTANT: For toasts, use shadcn's toast (NOT sonner!):
- Import: import { useToast } from "@/hooks/use-toast"
- Component: import { Toaster } from "@/components/ui/toaster"

## Response Format (JSON)

{
  "summary": "Brief description of the plan",
  "files": [
    {
      "path": "app/page.tsx",
      "operation": "create" | "update" | "delete",
      "reason": "Why this file needs to be created/updated",
      "updateSections": [  // Only for updates
        { "description": "What to change in this file" }
      ],
      "dependencies": ["lib/types.ts"]  // Files that must exist first
    }
  ],
  "dependencies": ["lucide-react"],  // npm packages to add
  "complexity": 5  // 1-10 scale
}`;
}

/**
 * Get intent-specific prompt sections
 */
function getIntentSpecificPrompt(intent: IntentClassification): string {
  switch (intent.intent) {
    case 'create':
      return `
For CREATE intent:
- Plan ONLY app-specific files, NOT basic UI components
- Include: app/page.tsx, lib/api.ts, lib/types.ts, and app-specific components
- Consider the data sources and their endpoints

### Special Guidance for Kognitos Automations:

If the data source is Kognitos:
- **DO NOT** plan a generic "automation list" or "automation trigger" page
- **DO** plan files for the SPECIFIC functionality described in the automation's EnglishCode
- The UI should be tailored to the business process, not a generic automation runner
- Example: If automation processes invoices, plan InvoiceProcessing.tsx, NOT AutomationList.tsx

Key files to plan for Kognitos-based UIs:
- app/page.tsx - Custom UI for the specific automation's purpose
- lib/api.ts - API calls to trigger and fetch automation data
- lib/types.ts - TypeScript types for the automation's inputs/outputs
- components/[BusinessSpecific].tsx - Components specific to the automation's domain
`;


    case 'update':
      return `
For UPDATE intent:
- Only modify files that need changes
- Preserve existing working code
- Change Summary: ${intent.updateScope?.changeSummary || 'Not specified'}
- Likely affected files: ${intent.updateScope?.affectedFiles?.join(', ') || 'To be determined'}
`;

    case 'fix':
      return `
For FIX intent:
- Analyze the error carefully to determine the correct fix
- Make minimal changes to fix the issue
- Error: ${intent.fixScope?.errorDescription || 'Not specified'}
- File: ${intent.fixScope?.errorFile || 'Unknown'}

### Types of Fixes:

1. **Module Not Found / Import Error for @radix-ui/***:
   - ALL Radix UI packages are ALREADY installed in the template!
   - The correct fix is to use the SHADCN WRAPPER instead of direct Radix imports:
     ❌ WRONG: import { Tabs } from "@radix-ui/react-tabs"
     ✅ CORRECT: import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
   - This applies to ALL @radix-ui packages - they should use @/components/ui/* wrappers

1b. **Module Not Found for @/styles/globals.css**:
   - The CSS file is at app/globals.css, NOT @/styles/globals.css
   - Fix the import in app/layout.tsx:
     ❌ WRONG: import "@/styles/globals.css"
     ✅ CORRECT: import "./globals.css"
   - BETTER: Don't regenerate layout.tsx at all - it already exists with correct imports!

2. **Module Not Found for other packages** (recharts, date-fns, etc.):
   - Add the package to the "dependencies" array in your response
   - AND update the file to use the correct import

3. **Export Error ("is not exported from")**:
   - Fix the import statement (check named vs default export)
   - Check the @/components/ui/* component exports

4. **Code Error (TypeError, ReferenceError, etc.)**:
   - Target the specific file mentioned in the error
   - Fix the bug in the code

5. **Build/Compilation Error**:
   - Fix syntax errors or type errors in the relevant file

6. **Database Connection Issues**:
   - **CRITICAL**: Look at the "Configuration Files" section in the user message
   - Database connection strings should be in .env.local, NOT hardcoded in lib/db.ts
   - If user says "wrong database connection", check EXISTING FILES for:
     * Files marked with [ENV_FILE] or [DATABASE_CONNECTION] patterns
     * .env.local file - this is where DATABASE_URL should be set
   - Plan to update the .env.local file with the correct connection string
   - The correct DATABASE_URL is provided in the DATA SOURCES section - use that EXACT value
   - Do NOT guess or create placeholder connection strings!

IMPORTANT: Always include the file that needs fixing in your plan. For import errors, update the import statements to use the correct paths.
`;

    default:
      return '';
  }
}

/**
 * Extended file info with pattern detection
 */
interface ExtendedFileInfo {
  path: string;
  size: number;
  patterns?: string[];
  contentPreview?: string;
}

/**
 * Build the user message for the planning agent
 */
export function buildPlanningUserMessage(
  userPrompt: string,
  existingFiles: Array<{ path: string; size: number; patterns?: string[]; contentPreview?: string }>,
  dataSources: Array<{ name: string; type: string }>,
  endpointAnalysis: EndpointAnalysisResult | null,
  intentType: 'create' | 'update' | 'fix' | 'clarify'
): string {
  // Build file list with detected patterns
  const filesList = existingFiles.length > 0 
    ? existingFiles.map(f => {
        let line = `- ${f.path} (${f.size} chars)`;
        if (f.patterns && f.patterns.length > 0) {
          line += ` [CONTAINS: ${f.patterns.join(', ')}]`;
        }
        return line;
      }).join('\n')
    : 'No existing files - new project';
  
  // Build config files section with content previews
  const configFiles = existingFiles.filter(f => 
    f.patterns?.includes('ENV_FILE') || 
    f.patterns?.includes('DATABASE_CONNECTION') ||
    f.path.includes('.env')
  );
  
  const configFilesSection = configFiles.length > 0 
    ? `\n## Configuration Files (Important for FIX intents)
These files contain environment variables and database connection settings:

${configFiles.map(f => {
  let section = `### ${f.path}`;
  if (f.contentPreview) {
    section += `\n\`\`\`\n${f.contentPreview}${f.size > 500 ? '\n... (truncated)' : ''}\n\`\`\``;
  }
  return section;
}).join('\n\n')}`
    : '';

  return `## User Request
"${userPrompt}"

## Existing Files
${filesList}
${configFilesSection}

## Available Data Sources
${dataSources.map(ds => `- ${ds.name} (${ds.type})`).join('\n') || 'None'}

${endpointAnalysis ? `
## Identified Endpoints
${endpointAnalysis.endpoints.map(ep => `- ${ep.method} ${ep.path}: ${ep.reason}`).join('\n')}
` : ''}

Create a plan for ${intentType === 'create' ? 'building' : intentType === 'update' ? 'updating' : 'fixing'} the code.

**IMPORTANT for FIX intent:** If the user mentions database connection issues:
1. Check the Configuration Files section above for .env.local or similar files
2. The actual DATABASE_URL should be updated in environment files, not hardcoded in code
3. Look for files with [DATABASE_CONNECTION] pattern - these use the database config`;
}

