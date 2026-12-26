/** Claude request settings shared by the browser and the serverless endpoint. */

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-6';
/** Room for thinking and the answer. The answer itself is under 450 words. */
export const MAX_TOKENS = 16_000;
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// Older models answer 400 when they get an effort level.
const TAKES_EFFORT = /^claude-[a-z]+-(?:4-[6-9]|[5-9])(?!\d)/;
const TAKES_FALLBACKS = new Set(['claude-opus-5-6', 'claude-sonnet-5-6']);

/**
 * Body fields that depend on the model. Thinking and temperature are left out on purpose:
 * current models always think and reject sampling settings.
 * fallbacks: a match report can trip a safety filter by accident; the API then answers with another model.
 */
export function claudeOptions(model, effort = 'medium') {
    return {
        ...(TAKES_EFFORT.test(model) ? { output_config: { effort } } : {}),
        ...(TAKES_FALLBACKS.has(model) ? { fallbacks: 'default' } : {})
    };
}

/** "claude-opus-5-6" -> "Claude Opus 5.6". Other providers' ids are readable as they are. */
export function modelLabel(id) {
    const [, name, major, minor] = String(id).match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/) ?? [];
    return name ? `Claude ${name[0].toUpperCase()}${name.slice(1)} ${major}${minor ? `.${minor}` : ''}` : String(id);
}
