/**
 * Agent Constants
 * 
 * Shared constants for the agent system including model names,
 * pre-installed dependencies, and other configuration.
 */

// Use Sonnet for planning (better reasoning), Haiku for file generation (faster)
export const PLANNING_MODEL = 'claude-sonnet-4-5-20250929';
export const FILE_GEN_MODEL = 'claude-3-5-haiku-20241022';

/**
 * Pre-installed dependencies in the template - no need to add these.
 * The planning agent will filter these out from dependency lists.
 */
export const PRE_INSTALLED_DEPENDENCIES = [
  // Utility libraries
  'recharts',
  'date-fns',
  'lucide-react',
  'react-dropzone',
  'cmdk',
  'embla-carousel-react',
  'react-day-picker',
  'react-resizable-panels',
  
  // All Radix UI primitives are pre-installed via shadcn
  '@radix-ui/react-accordion',
  '@radix-ui/react-alert-dialog',
  '@radix-ui/react-aspect-ratio',
  '@radix-ui/react-avatar',
  '@radix-ui/react-checkbox',
  '@radix-ui/react-collapsible',
  '@radix-ui/react-context-menu',
  '@radix-ui/react-dialog',
  '@radix-ui/react-dropdown-menu',
  '@radix-ui/react-hover-card',
  '@radix-ui/react-label',
  '@radix-ui/react-menubar',
  '@radix-ui/react-navigation-menu',
  '@radix-ui/react-popover',
  '@radix-ui/react-progress',
  '@radix-ui/react-radio-group',
  '@radix-ui/react-scroll-area',
  '@radix-ui/react-select',
  '@radix-ui/react-separator',
  '@radix-ui/react-slider',
  '@radix-ui/react-slot',
  '@radix-ui/react-switch',
  '@radix-ui/react-tabs',
  '@radix-ui/react-toast',
  '@radix-ui/react-toggle',
  '@radix-ui/react-toggle-group',
  '@radix-ui/react-tooltip',
  
  // Core dependencies
  'class-variance-authority',
  'clsx',
  'tailwind-merge',
  'next',
  'react',
  'react-dom',
];

/**
 * Available shadcn/ui components - DO NOT regenerate these
 */
export const SHADCN_COMPONENTS = [
  'Button',
  'Card',
  'Input',
  'Label',
  'Select',
  'Table',
  'Tabs',
  'Dialog',
  'Sheet',
  'Badge',
  'Skeleton',
  'ScrollArea',
  'Separator',
  'Checkbox',
  'RadioGroup',
  'Alert',
  'Avatar',
  'DropdownMenu',
  'Popover',
  'Progress',
  'Slider',
  'Switch',
  'Textarea',
  'Tooltip',
  'Accordion',
  'Toast',
  'Toaster',
  'Calendar',
  'Carousel',
  'Combobox',
  'Command',
  'ContextMenu',
  'Menubar',
  'NavigationMenu',
  'Breadcrumb',
  'Pagination',
  'Resizable',
];

