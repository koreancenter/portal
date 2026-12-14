import {
  normalizeBulletListStyle,
  normalizeOrderedListStyle,
  type BulletListStyle,
  type OrderedListStyle,
} from './documentLists';

const HANGUL = Array.from('가나다라마바사아자차카타파하');
const CIRCLED_HANGUL = Array.from('㉮㉯㉰㉱㉲㉳㉴㉵㉶㉷㉸㉹㉺㉻');
const LOWER_ALPHA = Array.from('abcdefghijklmnopqrstuvwxyz');
const UPPER_ALPHA = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ');

const ROMAN_NUMERALS: ReadonlyArray<readonly [number, string]> = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

const BULLET_GLYPHS: Record<BulletListStyle, readonly string[]> = {
  'disc-circle-square': ['•', '◦', '▪', '–'],
  'square-circle-dash': ['▪', '◦', '–', '·'],
  'dash-arrow': ['–', '▸', '·'],
};

function alphabetic(value: number, symbols: readonly string[]): string {
  let result = '';
  let current = value;
  while (current > 0) {
    current -= 1;
    result = symbols[current % symbols.length] + result;
    current = Math.floor(current / symbols.length);
  }
  return result;
}

function toUpperRoman(value: number): string {
  if (value <= 0 || value >= 4000) return `${value}`;
  let remaining = value;
  let result = '';
  for (const [num, sym] of ROMAN_NUMERALS) {
    while (remaining >= num) {
      result += sym;
      remaining -= num;
    }
  }
  return result;
}

export function koreanOfficialListMarker(level: number, value: number): string {
  if (level === 7 && value === 0) return '⓪';
  if (value <= 0) return `${value}.`;
  switch (level) {
    case 2: return `${alphabetic(value, HANGUL)}.`;
    case 3: return `${value})`;
    case 4: return `${alphabetic(value, HANGUL)})`;
    case 5: return `(${value})`;
    case 6: return `(${alphabetic(value, HANGUL)})`;
    case 7: return value <= 20 ? String.fromCodePoint(0x2460 + value - 1) : `${value}.`;
    case 8: return CIRCLED_HANGUL[value - 1] ?? `${value}.`;
    default: return `${value}.`;
  }
}

export function orderedListMarker(
  style: OrderedListStyle,
  level: number,
  value: number,
  ancestors: readonly number[] = []
): string {
  if (style === 'ko-official') {
    return koreanOfficialListMarker(level, value);
  }
  if (style === 'decimal-outline') {
    return `${[...ancestors, value].join('.')}.`;
  }
  if (value <= 0) return `${value}.`;

  if (style === 'id-official') {
    const normalizedLevel = ((level - 1) % 6) + 1;
    switch (normalizedLevel) {
      case 2: return `${alphabetic(value, LOWER_ALPHA)}.`;
      case 3: return `${value})`;
      case 4: return `${alphabetic(value, LOWER_ALPHA)})`;
      case 5: return `(${value})`;
      case 6: return `(${alphabetic(value, LOWER_ALPHA)})`;
      default: return `${value}.`;
    }
  }

  // roman-alpha: I. -> A. -> 1. -> a. -> 1) -> (a)
  const normalizedLevel = ((level - 1) % 6) + 1;
  switch (normalizedLevel) {
    case 1: return `${toUpperRoman(value)}.`;
    case 2: return `${alphabetic(value, UPPER_ALPHA)}.`;
    case 3: return `${value}.`;
    case 4: return `${alphabetic(value, LOWER_ALPHA)}.`;
    case 5: return `${value})`;
    case 6: return `(${alphabetic(value, LOWER_ALPHA)})`;
    default: return `${toUpperRoman(value)}.`;
  }
}

export function bulletListMarker(style: BulletListStyle, level: number): string {
  const glyphs = BULLET_GLYPHS[style];
  const index = Math.max(0, level - 1) % glyphs.length;
  return glyphs[index];
}

function resolveListContext(
  list: HTMLOListElement | HTMLUListElement,
  root: Element,
  isKoreanFallback: boolean
): { level: number; orderedStyle?: OrderedListStyle; bulletStyle?: BulletListStyle } {
  const tag = list.tagName;
  const chain: Element[] = [list];
  let parentLi = list.parentElement;
  while (parentLi && parentLi.tagName === 'LI' && root.contains(parentLi)) {
    const parentList = parentLi.parentElement;
    if (parentList && parentList.tagName === tag && root.contains(parentList)) {
      chain.unshift(parentList);
      parentLi = parentList.parentElement;
    } else {
      break;
    }
  }

  const rootList = chain[0];
  const level = chain.length;
  if (tag === 'OL') {
    const explicit = normalizeOrderedListStyle(rootList.getAttribute('data-list-style'));
    const orderedStyle: OrderedListStyle = explicit ?? (isKoreanFallback ? 'ko-official' : 'id-official');
    return { level, orderedStyle };
  }
  const explicit = normalizeBulletListStyle(rootList.getAttribute('data-list-style'));
  return { level, bulletStyle: explicit ?? 'disc-circle-square' };
}

function getOrderedAncestorValues(list: HTMLOListElement, root: Element): number[] {
  const values: number[] = [];
  let current: Element | null = list;
  while (current) {
    const parentLi: HTMLElement | null = current.parentElement;
    if (!parentLi || parentLi.tagName !== 'LI' || !root.contains(parentLi)) break;
    const parentList: HTMLElement | null = parentLi.parentElement;
    if (!parentList || parentList.tagName !== 'OL' || !root.contains(parentList)) break;
    let index = (parentList as HTMLOListElement).start;
    for (const child of parentList.children) {
      if (child === parentLi) break;
      if (child.tagName === 'LI') index += 1;
    }
    values.unshift(index);
    current = parentList;
  }
  return values;
}

// html2canvas-pro cannot interpret custom CSS @counter-style or CSS counters.
// Materialize markers only in its cloned document, leaving editable and saved HTML untouched.
export function materializeDocumentListMarkers(element: HTMLElement): void {
  const roots = element.querySelectorAll('.doc-render-body, .tiptap-editor-content, .kcn-korean-official');
  const seenLists = new Set<Element>();

  for (const root of roots) {
    const isKoreanFallback = root.classList.contains('kcn-korean-official');
    for (const list of root.querySelectorAll('ol, ul')) {
      if (seenLists.has(list)) continue;
      seenLists.add(list);

      const typedList = list as HTMLOListElement | HTMLUListElement;
      const { level, orderedStyle, bulletStyle } = resolveListContext(typedList, root, isKoreanFallback);
      const ancestors =
        orderedStyle === 'decimal-outline'
          ? getOrderedAncestorValues(typedList as HTMLOListElement, root)
          : [];

      let value = typedList.tagName === 'OL' ? (typedList as HTMLOListElement).start : 1;
      typedList.style.listStyleType = 'none';

      for (const item of typedList.children) {
        if (item.tagName !== 'LI') continue;
        const marker = element.ownerDocument.createElement('span');
        marker.textContent = orderedStyle
          ? orderedListMarker(orderedStyle, level, value, ancestors)
          : bulletListMarker(bulletStyle ?? 'disc-circle-square', level);
        marker.setAttribute('aria-hidden', 'true');
        marker.style.cssText = 'position: absolute; right: 100%; padding-right: 0.45em; white-space: nowrap;';
        const listItem = item as HTMLLIElement;
        listItem.style.position = 'relative';
        listItem.prepend(marker);
        value += 1;
      }
    }
  }
}

export const materializeKoreanListMarkers = materializeDocumentListMarkers;
