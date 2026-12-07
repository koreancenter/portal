const HANGUL = Array.from('가나다라마바사아자차카타파하');
const CIRCLED_HANGUL = Array.from('㉮㉯㉰㉱㉲㉳㉴㉵㉶㉷㉸㉹㉺㉻');

function alphabeticHangul(value: number): string {
  let result = '';
  while (value > 0) {
    value -= 1;
    result = HANGUL[value % HANGUL.length] + result;
    value = Math.floor(value / HANGUL.length);
  }
  return result;
}

export function koreanOfficialListMarker(level: number, value: number): string {
  if (level === 7 && value === 0) return '⓪';
  if (value <= 0) return `${value}.`;
  switch (level) {
    case 2: return `${alphabeticHangul(value)}.`;
    case 3: return `${value})`;
    case 4: return `${alphabeticHangul(value)})`;
    case 5: return `(${value})`;
    case 6: return `(${alphabeticHangul(value)})`;
    case 7: return value <= 20 ? String.fromCodePoint(0x2460 + value - 1) : `${value}.`;
    case 8: return CIRCLED_HANGUL[value - 1] ?? `${value}.`;
    default: return `${value}.`;
  }
}

// html2canvas-pro cannot interpret custom CSS counter styles. Materialize markers
// only in its cloned document, leaving editable and saved HTML untouched.
export function materializeKoreanListMarkers(element: HTMLElement): void {
  for (const root of element.querySelectorAll('.kcn-korean-official')) {
    for (const list of root.querySelectorAll('ol')) {
      let level = 1;
      let ancestor = list.parentElement?.closest('ol');
      while (ancestor && root.contains(ancestor)) {
        level += 1;
        ancestor = ancestor.parentElement?.closest('ol') ?? null;
      }

      let value = list.start;
      list.style.listStyleType = 'none';
      for (const item of list.children) {
        if (item.tagName !== 'LI') continue;
        const marker = element.ownerDocument.createElement('span');
        marker.textContent = koreanOfficialListMarker(level, value);
        marker.setAttribute('aria-hidden', 'true');
        marker.style.cssText = 'position: absolute; right: 100%; padding-right: 0.5em; white-space: nowrap;';
        const listItem = item as HTMLLIElement;
        listItem.style.position = 'relative';
        listItem.prepend(marker);
        value += 1;
      }
    }
  }
}
