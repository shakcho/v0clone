/**
 * Dependency Filter
 * 
 * Filters out pre-installed dependencies from the plan.
 */

import type { PlanningResult } from '../types';
import { PRE_INSTALLED_DEPENDENCIES } from '../constants';
import { log } from './event-emitter';

/**
 * Filter out pre-installed dependencies from the plan
 */
export function filterPreInstalledDependencies(plan: PlanningResult): PlanningResult {
  if (!plan.dependencies?.length) {
    return plan;
  }
  
  const originalDeps = [...plan.dependencies];
  const filteredDeps = originalDeps.filter(dep => !isPreInstalled(dep));
  
  logFilteredDependencies(originalDeps, filteredDeps);
  
  return {
    ...plan,
    dependencies: filteredDeps,
  };
}

/**
 * Check if a dependency is pre-installed
 */
function isPreInstalled(dep: string): boolean {
  return PRE_INSTALLED_DEPENDENCIES.some(preInstalled => 
    dep === preInstalled || dep.startsWith(preInstalled + '@')
  );
}

/**
 * Log which dependencies were filtered
 */
function logFilteredDependencies(original: string[], filtered: string[]): void {
  const removed = original.filter(d => !filtered.includes(d));
  if (removed.length > 0) {
    log(`Filtered pre-installed dependencies: ${removed.join(', ')}`);
  }
}
