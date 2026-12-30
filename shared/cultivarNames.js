// Only catalog reads have extra name forms. A custom plant is always just the
// grower's own label, even when it looks like a catalog name.
export function namesFor(plant) {
  return plant.names ?? { listing: plant.name, additional: [] };
}

export const nameLabels = {
  cyrillic: 'Cyrillic',
  english: 'English translation',
  alias: 'Alias',
};

export function nameLabel(form) {
  const label = nameLabels[form.kind];
  return form.suggested ? `Suggested ${label}` : label;
}

// Normalize for matching only. Never use these keys for display or identity.
export function searchKey(value) {
  return value.normalize('NFC').toLowerCase().replaceAll('ё', 'е')
    .replace(/[\s\p{Dash_Punctuation}'’‘`.^]+/gu, '');
}

export function matchName(plant, key) {
  if (!key) return null;
  const { listing, additional } = namesFor(plant);
  let best = null;
  function consider(text, form) {
    const candidate = searchKey(text);
    const position = candidate.indexOf(key);
    if (position < 0) return;
    const rank = candidate === key ? 0 : position === 0 ? 1 : 2;
    if (!best || rank < best.rank) best = { rank, form, text };
  }
  consider(listing, null);
  for (const form of additional) {
    consider(form.text, form);
    if (form.variant) consider(form.variant, form);
    for (const alias of form.searchAliases ?? []) consider(alias, form);
  }
  return best;
}

export function labelOption(form) {
  return form.suggested ? `suggested-${form.kind}` : form.kind;
}

function labelNames(plant, selected) {
  const { listing, additional } = namesFor(plant);
  const names = { listing };
  for (const form of additional) {
    if (selected[labelOption(form)]) {
      const text = form.variant && selected.variants?.[plant.id] ? form.variant : form.text;
      names[form.kind] = form.suggested ? `? ${text}` : text;
    }
  }
  return names;
}

export function labelLines(plant, selected) {
  return Object.values(labelNames(plant, selected));
}

export function labelCsv(plants, selected, baseUrl) {
  const rows = [['name', 'alias', 'description', 'url', 'cyrillic', 'englishTranslation']];
  for (const plant of plants) {
    const { listing, alias = '', cyrillic = '', english = '' } = labelNames(plant, selected);
    rows.push([listing, alias, plant.description || '', plant.id ? `${baseUrl}/${plant.id}` : '', cyrillic, english]);
  }
  const escape = text => /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  return '\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\r\n');
}
