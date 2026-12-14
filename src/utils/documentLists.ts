import type { Locale } from '../types';

export type OrderedListStyle =
  | 'ko-official'
  | 'id-official'
  | 'roman-alpha'
  | 'decimal-outline';

export type BulletListStyle =
  | 'disc-circle-square'
  | 'square-circle-dash'
  | 'dash-arrow';

export type DocumentListStyle = OrderedListStyle | BulletListStyle;

export const ORDERED_LIST_STYLES: readonly OrderedListStyle[] = [
  'ko-official',
  'id-official',
  'roman-alpha',
  'decimal-outline',
];

export const BULLET_LIST_STYLES: readonly BulletListStyle[] = [
  'disc-circle-square',
  'square-circle-dash',
  'dash-arrow',
];

export const DEFAULT_BULLET_LIST_STYLE: BulletListStyle = 'disc-circle-square';

const ORDERED_STYLE_SET = new Set<string>(ORDERED_LIST_STYLES);
const BULLET_STYLE_SET = new Set<string>(BULLET_LIST_STYLES);

export function normalizeOrderedListStyle(value: unknown): OrderedListStyle | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return ORDERED_STYLE_SET.has(trimmed) ? (trimmed as OrderedListStyle) : null;
}

export function normalizeBulletListStyle(value: unknown): BulletListStyle | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return BULLET_STYLE_SET.has(trimmed) ? (trimmed as BulletListStyle) : null;
}

export function getDefaultOrderedListStyle(language?: Locale): OrderedListStyle {
  if (language === 'id' || language === 'en') return 'id-official';
  return 'ko-official';
}

export function resolveOrderedListStyle(value: unknown, language?: Locale): OrderedListStyle {
  return normalizeOrderedListStyle(value) ?? getDefaultOrderedListStyle(language);
}

export function resolveBulletListStyle(value: unknown): BulletListStyle {
  return normalizeBulletListStyle(value) ?? DEFAULT_BULLET_LIST_STYLE;
}
