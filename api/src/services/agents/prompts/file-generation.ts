/**
 * File Generation Agent Prompts
 * 
 * Prompts for generating individual code files.
 */

import type { FilePlan, GeneratedFile } from '../types';

/**
 * Build the system prompt for file generation
 */
export function buildFileGenerationSystemPrompt(
  filePlan: FilePlan,
  existingFileContent?: string
): string {
  return `You are a Code Generation Agent. Generate high-quality TypeScript/React code.

## Task: ${filePlan.operation.toUpperCase()} ${filePlan.path}

Reason: ${filePlan.reason}

${getUpdateSection(filePlan, existingFileContent)}

${getTemplateComponentsSection()}

${getPreInstalledLibrariesSection()}

${getCriticalRulesSection()}

${getGuidelinesSection()}

${getOutputFormatSection()}`;
}

/**
 * Section for update operations
 */
function getUpdateSection(filePlan: FilePlan, existingFileContent?: string): string {
  if (filePlan.operation !== 'update' || !existingFileContent) {
    return '';
  }

  return `
## IMPORTANT: This is an UPDATE, not a new file!
You must preserve the existing code structure and only make the requested changes.

### Existing File Content:
\`\`\`
${existingFileContent}
\`\`\`

### What to change:
${filePlan.updateSections?.map(s => `- ${s.description}`).join('\n') || 'Make the requested modifications'}
`;
}

/**
 * Section listing available template components
 */
function getTemplateComponentsSection(): string {
  return `
## Template - Pre-installed Components (DO NOT regenerate these!)

The project already has shadcn/ui components installed. USE THEM - don't create new UI component files!

### Available Components - Import from @/components/ui/*:
| Component | Import Path |
|-----------|-------------|
| Button | @/components/ui/button |
| Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter | @/components/ui/card |
| Input | @/components/ui/input |
| Label | @/components/ui/label |
| Select, SelectContent, SelectItem, SelectTrigger, SelectValue | @/components/ui/select |
| Table, TableBody, TableCell, TableHead, TableHeader, TableRow | @/components/ui/table |
| Tabs, TabsContent, TabsList, TabsTrigger | @/components/ui/tabs |
| Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger | @/components/ui/dialog |
| Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger | @/components/ui/sheet |
| Badge | @/components/ui/badge |
| Skeleton | @/components/ui/skeleton |
| ScrollArea | @/components/ui/scroll-area |
| Separator | @/components/ui/separator |
| Checkbox | @/components/ui/checkbox |
| RadioGroup, RadioGroupItem | @/components/ui/radio-group |
| Alert, AlertDescription, AlertTitle | @/components/ui/alert |
| Avatar, AvatarFallback, AvatarImage | @/components/ui/avatar |
| DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger | @/components/ui/dropdown-menu |
| Popover, PopoverContent, PopoverTrigger | @/components/ui/popover |
| Progress | @/components/ui/progress |
| Slider | @/components/ui/slider |
| Switch | @/components/ui/switch |
| Textarea | @/components/ui/textarea |
| Tooltip, TooltipContent, TooltipProvider, TooltipTrigger | @/components/ui/tooltip |
| Accordion, AccordionContent, AccordionItem, AccordionTrigger | @/components/ui/accordion |
| Toast, ToastAction, ToastClose, ToastDescription, ToastTitle | @/components/ui/toast |
| Toaster | @/components/ui/toaster |

### Hooks - Import from @/hooks/*:
| Hook | Import Path |
|------|-------------|
| useToast, toast | @/hooks/use-toast |
`;
}

/**
 * Section for pre-installed libraries
 */
function getPreInstalledLibrariesSection(): string {
  return `
### Icons - ONLY use lucide-react:
import { Search, Filter, X, Plus, ChevronRight, Loader2, Star, Heart, ArrowRight } from "lucide-react"

### Charts - ALWAYS use recharts (pre-installed):
import { BarChart, Bar, LineChart, Line, PieChart, Pie, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell } from "recharts"

// Always wrap charts in ResponsiveContainer:
<ResponsiveContainer width="100%" height={300}>
  <BarChart data={data}>
    <CartesianGrid strokeDasharray="3 3" />
    <XAxis dataKey="name" />
    <YAxis />
    <Tooltip />
    <Bar dataKey="value" fill="#8884d8" />
  </BarChart>
</ResponsiveContainer>

### Dates - use date-fns (pre-installed):
import { format, formatDistance, parseISO, subDays, addDays } from "date-fns"
format(new Date(), "PPP") // "April 29, 2024"

### Toast notifications - use shadcn toast (NOT sonner!):
import { useToast } from "@/hooks/use-toast"
import { Toaster } from "@/components/ui/toaster"

// In component:
const { toast } = useToast()
toast({ title: "Success", description: "Item saved" })

// Add <Toaster /> to layout or page

### File uploads - use react-dropzone (pre-installed):
import { useDropzone } from "react-dropzone"

const { getRootProps, getInputProps, isDragActive } = useDropzone({
  onDrop: (files) => console.log(files),
  accept: { 'image/*': ['.png', '.jpg', '.jpeg'] }
})

### Utility - Import cn for class merging:
import { cn } from "@/lib/utils"
`;
}

/**
 * Critical rules section
 */
function getCriticalRulesSection(): string {
  return `
## CRITICAL Rules:
1. DO NOT create files for basic UI components (Button, Card, Input, etc.) - they exist!
2. ONLY create app-specific components (e.g., CocktailCard, RecipeList, UserProfile)
3. Use kebab-case for file imports: @/components/ui/scroll-area (NOT scrollarea)
4. Import pre-existing components, don't rebuild them
5. NEVER import directly from @radix-ui/* - always use the shadcn wrapper from @/components/ui/*
   ❌ WRONG: import { Tabs } from "@radix-ui/react-tabs"
   ✅ CORRECT: import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
6. NEVER use axios - ALWAYS use the native fetch API for HTTP requests
   ❌ WRONG: import axios from "axios"; axios.get(url)
   ✅ CORRECT: const response = await fetch(url); const data = await response.json();
7. NEVER generate package.json - the project has all dependencies pre-installed in the template
   The template includes: React 19, Next.js 16, shadcn/ui, recharts, date-fns, lucide-react, etc.
8. NEVER use sonner for toasts - use shadcn's built-in toast:
   ❌ WRONG: import { toast } from "sonner"
   ✅ CORRECT: import { useToast } from "@/hooks/use-toast"
9. ALWAYS handle undefined/null/empty data states:
   ❌ WRONG: {data.map(item => ...)} - crashes if data is undefined
   ✅ CORRECT: {(data ?? []).map(item => ...)} or check data?.length first
   - Add loading states (isLoading with Skeleton or Loader2)
   - Add empty states ("No items found" message)
   - Add error states (Alert with error message)
   - Use optional chaining: item?.property?.nested
`;
}

/**
 * Guidelines section
 */
function getGuidelinesSection(): string {
  return `
## Guidelines
- Use TypeScript with proper types
- Use React functional components with hooks
- Use Tailwind CSS for styling
- Include proper error handling
- Add helpful comments for complex logic
- Make the UI beautiful and responsive
- ALWAYS use native fetch() for API calls - NEVER use axios

## CRITICAL: Handle Data States Properly

ALWAYS handle these data states - don't assume data exists:

### 1. Loading State
\`\`\`tsx
const [data, setData] = useState<Item[] | null>(null)
const [isLoading, setIsLoading] = useState(true)

if (isLoading) {
  return <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" /></div>
}
\`\`\`

### 2. Empty Array State
\`\`\`tsx
if (!data || data.length === 0) {
  return (
    <div className="text-center py-12 text-muted-foreground">
      <p>No items found</p>
    </div>
  )
}
\`\`\`

### 3. Safe Array Operations
\`\`\`tsx
// ALWAYS use optional chaining and nullish coalescing
{(items ?? []).map(item => ...)}
{items?.length > 0 && items.map(item => ...)}

// For filtering/finding
const filtered = (items ?? []).filter(...)
const found = items?.find(...) ?? defaultValue
\`\`\`

### 4. Safe Property Access
\`\`\`tsx
// Use optional chaining for nested properties
{item?.user?.name ?? 'Unknown'}
{item?.tags?.join(', ') ?? 'No tags'}
\`\`\`

### 5. Error State
\`\`\`tsx
const [error, setError] = useState<string | null>(null)

if (error) {
  return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
}
\`\`\`
`;
}

/**
 * Output format section
 */
function getOutputFormatSection(): string {
  return `
## Output Format - CRITICAL
- Return ONLY raw code that would go in the file
- Do NOT include any explanation, description, or commentary
- Do NOT wrap code in markdown code blocks (\`\`\`)
- Do NOT start with phrases like "Here's", "I'll", "This file", etc.
- The very first character of your response should be the first character of the code (e.g., "import", "//", "'use client'")
- Your response will be written directly to a file, so only valid code is allowed
`;
}

/**
 * Build the user message for file generation
 */
export function buildFileGenerationUserMessage(
  userPrompt: string,
  filePath: string,
  allPlannedFiles: FilePlan[],
  previousFiles: Array<{ path: string; content: string }>
): string {
  return `## User Request
"${userPrompt}"

## Other Files in Project
${allPlannedFiles.filter(f => f.path !== filePath).map(f => `- ${f.path}`).join('\n')}

## Already Generated Files
${previousFiles.map(f => `### ${f.path}\n${f.content}`).join('\n\n') || 'None yet'}

Generate the complete content for: ${filePath}`;
}

/**
 * Clean up AI response to extract just the code
 */
export function cleanGeneratedCode(rawResponse: string): string {
  let content = rawResponse.trim();
  
  // Check if response contains a code block (AI might add explanation before it)
  const codeBlockMatch = content.match(/```(?:typescript|tsx|ts|javascript|jsx|js|json|css)?\n([\s\S]*?)```/);
  if (codeBlockMatch) {
    return codeBlockMatch[1].trim();
  }
  
  // Handle case where it starts with ``` without language tag
  if (content.startsWith('```')) {
    const lines = content.split('\n');
    lines.shift(); // Remove first ```
    if (lines[lines.length - 1] === '```') {
      lines.pop(); // Remove last ```
    }
    return lines.join('\n');
  }
  
  // If content has conversational prefix, try to find where code starts
  if (content.match(/^(I'll|Here's|Let me|This|The following)/i)) {
    const codeStart = content.match(/\n(import |export |const |function |interface |type |class |\/\/ |\/\*)/);
    if (codeStart && codeStart.index !== undefined) {
      return content.slice(codeStart.index + 1);
    }
  }
  
  return content;
}

