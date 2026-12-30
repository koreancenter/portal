import DOMPurify from 'dompurify';
import { isSafeDesignImageUrl } from './designAssets';
import { normalizeBulletListStyle, normalizeOrderedListStyle } from './documentLists';

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'table',
  'colgroup',
  'col',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'span',
  'div',
  'img',
  'a',
];

const ALLOWED_ATTR = ['style', 'colspan', 'rowspan', 'class', 'src', 'alt', 'width', 'height', 'start', 'data-list-style', 'href', 'data-entity-kind', 'data-entity-id'];

const SAFE_INTERNAL_ENTITY_HREF = /^#\/entity\/(document|schedule|invoice)\/[A-Za-z0-9_-]+$/;

const SAFE_TEXT_ALIGN = new Set(['left', 'center', 'right', 'justify']);
const SAFE_COLOR = /^#[0-9a-f]{3,8}$/i;

export function normalizeSafeTextColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (SAFE_COLOR.test(value)) return value.toLowerCase();
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(value);
  if (!rgb || rgb.slice(1).some((component) => Number(component) > 255)) return null;
  return `#${rgb.slice(1).map((component) => Number(component).toString(16).padStart(2, '0')).join('')}`;
}

function sanitizeStyleValue(rawStyle: string): string | null {
  const safeParts: string[] = [];
  const declarations = (rawStyle || '').split(';');
  for (const decl of declarations) {
    const trimmed = decl.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();

    if (prop === 'text-align' && SAFE_TEXT_ALIGN.has(val.toLowerCase())) {
      safeParts.push(`text-align: ${val.toLowerCase()}`);
    } else if (prop === 'color') {
      const color = normalizeSafeTextColor(val);
      if (color) safeParts.push(`color: ${color}`);
    } else if (prop === 'font-size') {
      const pxMatch = /^(\d{1,2}(?:\.\d{1,2})?)px$/i.exec(val);
      const remMatch = /^(\d(?:\.\d{1,2})?)(rem|em)$/i.exec(val);
      if (pxMatch) {
        const num = Number(pxMatch[1]);
        if (num >= 8 && num <= 72) safeParts.push(`font-size: ${pxMatch[1]}px`);
      } else if (remMatch) {
        const num = Number(remMatch[1]);
        if (num >= 0.5 && num <= 4.5) safeParts.push(`font-size: ${remMatch[1]}${remMatch[2].toLowerCase()}`);
      }
    } else if (prop === 'line-height') {
      const lhMatch = /^(\d(?:\.\d{1,2})?)$/.exec(val);
      if (lhMatch) {
        const num = Number(lhMatch[1]);
        if (num >= 0.8 && num <= 3.0) safeParts.push(`line-height: ${lhMatch[1]}`);
      }
    } else if (prop === 'margin-left' && /^(0(?:\.0+)?|(?:[1-9]|1[0-2])(?:\.[0-9]+)?)rem$/.test(val)) {
      safeParts.push(`margin-left: ${val}`);
    } else if (
      (prop === 'width' || prop === 'min-width' || prop === 'max-width' || prop === 'height' || prop === 'max-height') &&
      /^(auto|\d{1,4}(px|%))$/.test(val)
    ) {
      safeParts.push(`${prop}: ${val}`);
    } else if (prop === 'display' && (val === 'block' || val === 'inline-block')) {
      safeParts.push(`display: ${val}`);
    } else if (prop === 'margin' && /^(0|auto|\d{1,3}px)(\s+(0|auto|\d{1,3}px)){0,3}$/.test(val)) {
      safeParts.push(`margin: ${val}`);
    }
  }
  return safeParts.length > 0 ? safeParts.join('; ') : null;
}

let hookRegistered = false;
function ensureSafeHooks(): void {
  if (hookRegistered) return;
  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'start') {
      if (node.nodeName.toLowerCase() !== 'ol' || !/^-?\d{1,9}$/.test(data.attrValue)) {
        data.keepAttr = false;
      }
      return;
    }
    if (data.attrName === 'data-list-style') {
      const tag = node.nodeName.toLowerCase();
      const isValid =
        (tag === 'ol' && normalizeOrderedListStyle(data.attrValue) !== null) ||
        (tag === 'ul' && normalizeBulletListStyle(data.attrValue) !== null);
      if (!isValid) {
        data.keepAttr = false;
      }
      return;
    }
    if (data.attrName === 'style') {
      const cleaned = sanitizeStyleValue(data.attrValue || '');
      if (cleaned) {
        data.attrValue = cleaned;
      } else {
        data.keepAttr = false;
      }
      return;
    }
    if (data.attrName === 'src') {
      if (node.nodeName.toLowerCase() !== 'img' || !isSafeDesignImageUrl(data.attrValue || '')) {
        data.keepAttr = false;
      }
      return;
    }
    if (data.attrName === 'href') {
      if (node.nodeName.toLowerCase() !== 'a' || !SAFE_INTERNAL_ENTITY_HREF.test(data.attrValue || '')) {
        data.keepAttr = false;
      }
      return;
    }
    if (data.attrName === 'data-entity-kind') {
      if (!/^(document|schedule|invoice)$/.test(data.attrValue || '')) {
        data.keepAttr = false;
      }
      return;
    }
    if (data.attrName === 'data-entity-id') {
      if (!/^[A-Za-z0-9_-]+$/.test(data.attrValue || '')) {
        data.keepAttr = false;
      }
    }
  });
  hookRegistered = true;
}

export function sanitizeDocumentHtml(rawHtml: string): string {
  ensureSafeHooks();
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'srcset'],
  });
}
