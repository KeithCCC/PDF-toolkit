import { ja, en, type MessageKey } from './catalog.ts';
export type LanguagePreference = 'auto' | 'ja' | 'en';
export type Locale = 'ja' | 'en';
export const dictionaries = { ja, en };
let locale: Locale = 'ja';
export function resolveLocale(preference: LanguagePreference, languages: readonly string[]): Locale {
  return preference === 'auto' ? (languages[0]?.toLowerCase().startsWith('ja') ? 'ja' : 'en') : preference;
}
export function setLocale(value: Locale) { locale = value; }
export function getLocale() { return locale; }
export function t(key: MessageKey, args: Record<string, unknown> = {}): string {
  return dictionaries[locale][key].replace(/\{(p\d+)\}/g, (_, name: string) => {
    if (!(name in args)) throw Error(`Missing translation argument ${key}.${name}`);
    return String(args[name]);
  });
}
