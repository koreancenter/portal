import test from 'node:test';
import assert from 'node:assert/strict';
import { TEXT_COLOR_PRESETS } from './TextColorPicker';

test('all preset text colors have sufficient contrast against white', () => {
  for (const color of TEXT_COLOR_PRESETS) {
    const components = color.slice(1).match(/../g);
    assert.ok(components && components.length === 3, color);
    const [red, green, blue] = components.map((component) => {
      const value = Number.parseInt(component, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const contrast = 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
    assert.ok(contrast >= 4.5, `${color}: ${contrast.toFixed(2)}:1`);
  }
});
