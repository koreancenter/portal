import type { DocumentContent, DocumentTranslations, Locale } from '../types';

export const DOCUMENT_LANGUAGES: readonly Locale[] = ['ko', 'en', 'id'];

export function isDocumentLanguage(value: unknown): value is Locale {
  return value === 'ko' || value === 'en' || value === 'id';
}

export function getDocumentLanguages(doc: {
  title: string;
  bodyHtml: string;
  defaultLang?: Locale;
  translations?: DocumentTranslations;
}): { defaultLang: Locale; translations: DocumentTranslations } {
  const defaultLang = doc.defaultLang ?? 'ko';
  return {
    defaultLang,
    translations: doc.translations ?? { [defaultLang]: { title: doc.title, bodyHtml: doc.bodyHtml } },
  };
}

export function getDocumentContent(
  doc: { title: string; bodyHtml: string; defaultLang?: Locale; translations?: DocumentTranslations },
  locale: Locale
): DocumentContent {
  const { defaultLang, translations } = getDocumentLanguages(doc);
  return translations[locale] ?? translations[defaultLang] ?? { title: doc.title, bodyHtml: doc.bodyHtml };
}

export function parseDocumentLanguages(
  input: unknown,
  defaultLang: unknown
): { defaultLang: Locale; translations: DocumentTranslations } {
  if (!isDocumentLanguage(defaultLang) || !input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid document languages or default language.');
  }
  const translations: DocumentTranslations = {};
  for (const [lang, value] of Object.entries(input)) {
    if (!isDocumentLanguage(lang) || !value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid document translation.');
    }
    const item = value as Record<string, unknown>;
    if (typeof item.title !== 'string' || !item.title.trim() || typeof item.bodyHtml !== 'string') {
      throw new Error('Each selected language must have a title and HTML content.');
    }
    translations[lang] = { title: item.title.trim(), bodyHtml: item.bodyHtml };
  }
  if (!translations[defaultLang]) throw new Error('The default language must be selected.');
  return { defaultLang, translations };
}

export function languagesFromRow(row: Record<string, unknown>): {
  defaultLang: Locale;
  translations: DocumentTranslations;
} {
  const defaultLang = isDocumentLanguage(row.default_lang) ? row.default_lang : 'ko';
  const translations: DocumentTranslations = {};
  for (const lang of DOCUMENT_LANGUAGES) {
    const title = row[`title_${lang}`];
    const bodyHtml = row[`content_${lang}`];
    if (typeof title === 'string' && typeof bodyHtml === 'string') {
      translations[lang] = { title, bodyHtml };
    }
  }
  if (!translations[defaultLang]) {
    translations[defaultLang] = { title: String(row.title), bodyHtml: String(row.body_html || '') };
  }
  return { defaultLang, translations };
}

export function languagesForSave(
  input: Record<string, unknown>,
  previous?: { title: string; bodyHtml: string; defaultLang?: Locale; translations?: DocumentTranslations }
): { defaultLang: Locale; translations: DocumentTranslations } {
  if (input.translations !== undefined || input.defaultLang !== undefined) {
    return parseDocumentLanguages(input.translations, input.defaultLang);
  }
  const existing = previous ? getDocumentLanguages(previous) : { defaultLang: 'ko' as const, translations: {} };
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) throw new Error('Document title is required.');
  return {
    defaultLang: existing.defaultLang,
    translations: {
      ...existing.translations,
      [existing.defaultLang]: { title, bodyHtml: typeof input.bodyHtml === 'string' ? input.bodyHtml : '' },
    },
  };
}

export function languageColumnValues(doc: { defaultLang?: Locale; translations?: DocumentTranslations; title: string; bodyHtml: string }): (string | null)[] {
  const { defaultLang, translations } = getDocumentLanguages(doc);
  return [
    defaultLang,
    ...DOCUMENT_LANGUAGES.flatMap((lang) => [translations[lang]?.title ?? null, translations[lang]?.bodyHtml ?? null]),
  ];
}
