import DOMPurify from 'dompurify';
import { isSafeDesignImageUrl } from './designAssets';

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
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'span',
  'div',
  'img',
];

const ALLOWED_ATTR = ['style', 'colspan', 'rowspan', 'class', 'src', 'alt', 'width', 'height'];

const SAFE_TEXT_ALIGN = new Set(['left', 'center', 'right', 'justify']);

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
    } else if (
      (prop === 'width' || prop === 'max-width' || prop === 'height' || prop === 'max-height') &&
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
