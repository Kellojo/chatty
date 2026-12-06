/**
 * How much of the OpenUI library the system prompt teaches (the user's
 * "Interactive UI" setting). Kept apart from `library.ts` so settings code
 * can name the tiers without loading the library.
 */
export const OPENUI_TIERS = ['essential', 'full'] as const;

export type OpenUITier = (typeof OPENUI_TIERS)[number];

export const DEFAULT_OPENUI_TIER: OpenUITier = 'essential';
