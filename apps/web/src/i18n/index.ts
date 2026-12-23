import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';

/**
 * §10.7 — one JSON file for P0, keyed by namespace:
 * `screen.<screen>.*`, `component.<component>.*`, `error.<CODE>`, `common.*`, `a11y.*`.
 * Interpolation only (`{{count}}`), never string concatenation.
 */
export const DEFAULT_LOCALE = 'en-US';

export function initI18n(): typeof i18n {
  if (i18n.isInitialized) return i18n;

  void i18n.use(initReactI18next).init({
    lng: DEFAULT_LOCALE,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: [DEFAULT_LOCALE],
    resources: {
      [DEFAULT_LOCALE]: { translation: en },
    },
    defaultNS: 'translation',
    interpolation: { escapeValue: false },
    returnNull: false,
    returnEmptyString: false,
  });

  return i18n;
}

initI18n();

export default i18n;
