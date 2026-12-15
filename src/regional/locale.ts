import { getCurrencyConfig } from './currencies';
import { getModuleRegion } from './region';

let cached: { language: string; country?: string; currency: string; locale: string } | undefined;

export function getRegionLocale(): string {
  const { uiLanguage, country, currency } = getModuleRegion();
  if (cached?.language === uiLanguage && cached.country === country && cached.currency === currency) return cached.locale;
  const activeCurrency = getCurrencyConfig(currency);
  const englishNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const localizedNames = new Intl.DisplayNames([uiLanguage], { type: 'region' });
  const countryCode = country && activeCurrency
    ? activeCurrency.defaultCountries.find(
      (code) => englishNames.of(code) === country || localizedNames.of(code) === country,
    )
    : undefined;
  const locale = uiLanguage === "ur" ? `ur-${countryCode || "PK"}-u-nu-latn` : countryCode ? `en-${countryCode}` : "en";
  cached = { language: uiLanguage, country, currency, locale };
  return locale;
}
