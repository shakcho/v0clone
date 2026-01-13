/**
 * File Type Detector
 * 
 * Determines the type of a generated file based on its path.
 */

import type { GeneratedFile } from '../types';

type FileType = GeneratedFile['type'];

/**
 * Determine the file type based on the file path
 */
export function getFileType(path: string): FileType {
  if (isLayout(path)) return 'layout';
  if (isPage(path)) return 'page';
  if (isLib(path)) return 'lib';
  if (isStyle(path)) return 'style';
  if (isConfig(path)) return 'config';
  if (isComponent(path)) return 'component';
  
  return 'component'; // default
}

function isLayout(path: string): boolean {
  return path.endsWith('layout.tsx') || path.endsWith('layout.ts');
}

function isPage(path: string): boolean {
  return path.startsWith('app/') && (path.endsWith('page.tsx') || path.endsWith('page.ts'));
}

function isLib(path: string): boolean {
  return path.startsWith('lib/') || path.includes('/lib/');
}

function isStyle(path: string): boolean {
  return path.endsWith('.css') || path.includes('globals.css');
}

function isConfig(path: string): boolean {
  return path.endsWith('.config.js') || path.endsWith('.config.ts') || path.endsWith('.json');
}

function isComponent(path: string): boolean {
  return path.startsWith('components/') || path.includes('/components/');
}
