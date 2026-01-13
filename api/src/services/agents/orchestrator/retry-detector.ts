/**
 * Retry Detector
 * 
 * Detects when a user is asking to retry a previous operation.
 */

/**
 * Patterns that indicate a retry request
 */
const RETRY_PATTERNS = [
  /^retry$/,
  /^try again$/,
  /^retry now$/,
  /^please retry$/,
  /^redo$/,
  /^do it again$/,
  /^run again$/,
  /^regenerate$/,
  /^try once more$/,
  /^one more time$/,
  /^again$/,
  /retry\s*(it|this|that)?/,
  /try\s*(it|this|that)?\s*again/,
  /do\s*(it|this|that)?\s*again/,
  /give\s*(it|this|that)?\s*(another|one more)\s*(try|shot|attempt)/,
];

/**
 * Short phrases that indicate a fix/retry when there's chat history
 */
const SHORT_RETRY_PHRASES = [
  'fix it',
  'fix this',
  'make it work',
  'just fix',
  'please fix',
];

const SHORT_PROMPT_THRESHOLD = 50;

/**
 * Check if the user is asking to retry/redo the previous operation
 */
export function isRetryRequest(
  prompt: string, 
  chatHistory?: { role: 'user' | 'assistant'; content: string }[]
): boolean {
  const promptLower = prompt.toLowerCase().trim();
  
  // Check against retry patterns
  if (matchesRetryPattern(promptLower)) {
    return true;
  }
  
  // Check for short prompts with fix-related phrases
  if (isShortFixRequest(promptLower, chatHistory)) {
    return true;
  }
  
  return false;
}

/**
 * Check if prompt matches any retry pattern
 */
function matchesRetryPattern(promptLower: string): boolean {
  return RETRY_PATTERNS.some(pattern => pattern.test(promptLower));
}

/**
 * Check if this is a short prompt that implies a fix/retry
 */
function isShortFixRequest(
  promptLower: string,
  chatHistory?: { role: 'user' | 'assistant'; content: string }[]
): boolean {
  if (promptLower.length >= SHORT_PROMPT_THRESHOLD) return false;
  if (!chatHistory?.length) return false;
  
  return SHORT_RETRY_PHRASES.some(phrase => promptLower.includes(phrase));
}
