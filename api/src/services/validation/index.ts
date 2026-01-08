/**
 * Validation Services
 * 
 * Pre-flight validation for data sources before code generation
 */

export {
  validateDataSource,
  validateDataSources,
  detectDynamicParameters,
  checkApiHealth,
  analyzeResponseStructure,
  replaceUrlParameters,
  formatValidationSummary,
} from './api-validator';

export type {
  ValidationResult,
  ValidationIssue,
  DynamicParameter,
  ApiHealthCheckResult,
} from './api-validator';

// Preflight validation (runs before code generation)
export {
  runPreflight,
  buildResolvedDataSources,
  analyzeRequiredEndpoints,
  convertAnalysisToEndpoints,
} from './preflight';

export type {
  PreflightResult,
  PreflightInterrupt,
  PreflightQuestion,
  PreflightOptions,
  ApiTestResult,
  RelevantEndpoint,
} from './preflight';

