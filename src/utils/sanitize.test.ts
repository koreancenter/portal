import test from 'node:test';
import assert from 'node:assert/strict';
import DOMPurify from 'dompurify';
import { normalizeSafeTextColor, sanitizeDocumentHtml } from './sanitize';

test('text colors serialized by the browser remain safe and usable in previews', () => {
  assert.equal(normalizeSafeTextColor('rgb(255, 0, 170)'), '#ff00aa');
  assert.equal(normalizeSafeTextColor('#ABCDEF'), '#abcdef');
  assert.equal(normalizeSafeTextColor('rgb(256, 0, 0)'), null);
  assert.equal(normalizeSafeTextColor('rgb(0, 0, 0); background: red'), null);
  assert.equal(normalizeSafeTextColor('url(javascript:alert(1))'), null);
});

test('table previews retain safe column widths while rejecting unsafe styles', () => {
  let hook: ((node: Element, data: { attrName: string; attrValue: string; keepAttr: boolean }) => void) | undefined;
  Object.assign(DOMPurify, {
    addHook: (_name: string, callback: typeof hook) => { hook = callback; },
    sanitize: (_html: string, config: { ALLOWED_TAGS: string[]; ALLOWED_ATTR: string[] }) => {
      assert.ok(config.ALLOWED_TAGS.includes('colgroup'));
      assert.ok(config.ALLOWED_TAGS.includes('col'));
      assert.ok(config.ALLOWED_ATTR.includes('start'));
      assert.ok(config.ALLOWED_ATTR.includes('data-list-style'));
      assert.ok(hook);
      const data = {
        attrName: 'style',
        attrValue: 'width: 272px; min-width: 25px; background: url(https://example.com); max-width: 99999px',
        keepAttr: true,
      };
      hook({} as Element, data);
      assert.equal(data.attrValue, 'width: 272px; min-width: 25px');
      for (const [tag, value, allowed] of [
        ['ol', '15', true],
        ['ol', '-1', true],
        ['ol', '1" onclick="alert(1)', false],
        ['ol', '1234567890', false],
        ['span', '2', false],
      ] as const) {
        const attr = { attrName: 'start', attrValue: value, keepAttr: true };
        hook({ nodeName: tag } as Element, attr);
        assert.equal(attr.keepAttr, allowed);
      }
      for (const [tag, value, allowed] of [
        ['ol', 'ko-official', true],
        ['ol', 'id-official', true],
        ['ol', 'roman-alpha', true],
        ['ol', 'decimal-outline', true],
        ['ol', 'disc-circle-square', false],
        ['ul', 'disc-circle-square', true],
        ['ul', 'square-circle-dash', true],
        ['ul', 'dash-arrow', true],
        ['ul', 'ko-official', false],
        ['ol', 'invalid-style', false],
        ['div', 'ko-official', false],
      ] as const) {
        const attr = { attrName: 'data-list-style', attrValue: value, keepAttr: true };
        hook({ nodeName: tag } as Element, attr);
        assert.equal(attr.keepAttr, allowed, `${tag} ${value}`);
      }
      return '';
    },
  });
  sanitizeDocumentHtml('<table></table>');
});
