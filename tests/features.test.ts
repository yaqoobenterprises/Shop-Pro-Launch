import { describe, it, expect, vi } from 'vitest';
import { FEATURES, isFeatureEnabled, FeatureFlags } from '../src/config/features';

describe('Feature Flags Configuration', () => {
  const expectedFlags: (keyof FeatureFlags)[] = [
    'regionSettings',
    'languageUr',
    'entryModes',
    'chatQueries',
    'accounting',
  ];

  const expectedState: Record<keyof FeatureFlags, boolean> = {
    regionSettings: false,
    languageUr: false,
    entryModes: false,
    chatQueries: true,
    accounting: false,
  };

  it('declares all expected feature flags with the intended release state', () => {
    for (const flag of expectedFlags) {
      expect(flag in FEATURES).toBe(true);
      expect(FEATURES[flag]).toBe(expectedState[flag]);
    }
  });

  it('exposes isFeatureEnabled helper with the configured state for each flag', () => {
    for (const flag of expectedFlags) {
      expect(isFeatureEnabled(flag)).toBe(expectedState[flag]);
    }
  });

  it('contains only the declared feature flags', () => {
    const keys = Object.keys(FEATURES) as (keyof FeatureFlags)[];
    expect(keys.sort()).toEqual(expectedFlags.slice().sort());
  });
  it('enables accounting in the release build without a shop allowlist',async()=>{
    try {
      vi.stubEnv('DEV',false);
      vi.stubEnv('VITE_ACCOUNTING_ENABLED','true');
      vi.resetModules();
      const release=await import('../src/config/features');
      expect(release.isFeatureEnabled('accounting')).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
