export function validateRecoveryConfig(config) {
  if (!config || config.reviewed !== true || config.schemaVersion !== 1) throw new Error('Review the versioned recovery configuration first.');
  if (/\bPENDING\b/.test(JSON.stringify(config))) throw new Error('Resolve pending recovery configuration before activation.');
  if (!/^[a-f0-9]{40}$/.test(config.application?.productionCommit || '')) throw new Error('Record the deployed application commit.');
  for (const section of ['database','auth','storage','platform','secretCustody']) {
    if (!config[section] || typeof config[section] !== 'object' || Array.isArray(config[section]) || !Object.keys(config[section]).length) throw new Error(`Complete the ${section} recovery configuration.`);
  }
  if (!Array.isArray(config.auth.providerNames) || !config.auth.providerNames.length || !Array.isArray(config.auth.redirectUrls) || !config.auth.redirectUrls.length
    || !config.auth.passwordAndMfaSettings || !config.auth.smtpRecovery || !config.secretCustody.jwtAndMfaRecoveryPlan) throw new Error('Record Auth settings, SMTP recovery and the signing/MFA recovery plan.');
  if (!Array.isArray(config.secretCustody.references) || !config.secretCustody.references.length) throw new Error('Record independent secret-custody references, without embedding secret values.');
}
