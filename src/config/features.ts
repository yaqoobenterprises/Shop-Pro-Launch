/**
 * Feature flag definitions and accessors for Shop Pro.
 * Feature flags control availability of staged Shop Pro features.
 */

export interface FeatureFlags {
  regionSettings: boolean;
  languageUr: boolean;
  entryModes: boolean;
  chatQueries: boolean;
  accounting: boolean;
}

export const FEATURES: FeatureFlags = {
  regionSettings: false,
  languageUr: false,
  entryModes: false,
  chatQueries: true,
  accounting: import.meta.env?.VITE_ACCOUNTING_ENABLED === "true",
};

/**
 * Accessor hook/helper for feature flags.
 * Returns boolean status of the requested feature flag.
 */
export function isFeatureEnabled(name: keyof FeatureFlags): boolean {
  return FEATURES[name] ?? false;
}
