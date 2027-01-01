import assert from 'node:assert/strict';
import test from 'node:test';
import { getContrastRatio } from '@mui/material/styles';
import { blossomChip, darkTheme, lightTheme } from '../src/theme.ts';

for (const { palette } of [lightTheme, darkTheme]) {
  test(`${palette.mode} headings remain readable on page and panel backgrounds`, () => {
    for (const surface of ['default', 'paper', 'inset'] as const) {
      assert.ok(getContrastRatio(palette.heading, palette.background[surface]) >= 4.5, surface);
    }
  });
}

test('catalog swatches retain readable labels, including on keyboard focus', () => {
  const swatches = [
    '#FF69B4',
    '#DC143C',
    '#8B008B',
    '#E6E6FA',
    '#4169E1',
    '#FFFFFF',
    '#FFD700',
    '#228B22',
    '#FF00FF',
  ];
  for (const color of swatches) {
    const chip = blossomChip(color);
    assert.equal(chip.bgcolor, color);
    assert.equal(chip['&.Mui-focusVisible']?.bgcolor, color);
    assert.ok(getContrastRatio(color, chip.color) >= 4.5, color);
  }
});

test('tags without a swatch use the active theme', () => {
  assert.equal(blossomChip(null).color, 'text.primary');
});
