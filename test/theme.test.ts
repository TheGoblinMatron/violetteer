import assert from 'node:assert/strict';
import test from 'node:test';
import { getContrastRatio } from '../src/theme.ts';
import { blossomChip, darkTheme, lightTheme, themeVariables } from '../src/theme.ts';

for (const theme of [lightTheme, darkTheme]) {
  const { palette } = theme;
  const tokens = themeVariables(theme);
  test(`${palette.mode} sign-in, text and field boundaries contrast on all surfaces`, () => {
    for (const surface of [
      palette.background.default,
      tokens['--surface'],
      tokens['--inset'],
      tokens['--wash'],
    ]) {
      for (const ink of [tokens['--plum'], tokens['--ink'], tokens['--muted'], tokens['--neutral-action']]) {
        assert.ok(getContrastRatio(ink, surface) >= 4.5, `${ink} on ${surface}`);
      }
      assert.ok(getContrastRatio(tokens['--stroke'], surface) >= 3, surface);
    }
    // Review choices change the inherited text color on hover and selection.
    for (const ink of [tokens['--plum'], tokens['--ink']]) {
      assert.ok(getContrastRatio(ink, tokens['--highlight']) >= 4.5);
    }
    assert.equal(tokens['--plum'], palette.primary.main);
    assert.ok(getContrastRatio(tokens['--success'], tokens['--success-surface']) >= 4.5);
    assert.ok(getContrastRatio(tokens['--ink'], tokens['--error-surface']) >= 4.5);
  });

  test(`${palette.mode} filled actions remain readable at rest and on hover`, () => {
    for (const name of ['primary', 'secondary', 'error', 'warning', 'success', 'info'] as const) {
      const { main, dark, contrastText } = palette[name];
      for (const background of [main, dark]) {
        assert.ok(getContrastRatio(contrastText, background) >= 4.5, `${name} on ${background}`);
      }
    }
  });

  test(`${palette.mode} headings remain readable on page and panel backgrounds`, () => {
    for (const surface of ['default', 'paper', 'inset'] as const) {
      assert.ok(getContrastRatio(palette.heading, palette.background[surface]) >= 4.5, surface);
    }
  });
}

test('catalog swatches retain readable labels, with a boundary on white', () => {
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
    assert.equal(chip.backgroundColor, color);
    assert.equal(chip.borderColor, color === '#FFFFFF' ? 'var(--stroke)' : 'transparent');
    assert.ok(getContrastRatio(color, chip.color) >= 4.5, color);
  }
});

test('tags without a swatch use the active theme', () => {
  assert.equal(blossomChip(null).color, 'var(--ink)');
});
