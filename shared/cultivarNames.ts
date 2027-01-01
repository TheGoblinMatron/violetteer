export type NameKind = keyof typeof nameLabels;
export interface NameForm {
  kind: NameKind;
  text: string;
  suggested?: boolean;
  variant?: string;
  source?: string;
  reviewed?: boolean;
  searchAliases?: string[];
}

export interface CultivarNames {
  listing: string;
  additional: NameForm[];
}

export interface NamedPlant {
  id?: number | null;
  name: string;
  names?: CultivarNames;
  description?: string | null;
}

export interface NameMatch {
  rank: number;
  text: string;
  form: NameForm | null;
}

type LabelOption = NameKind | `suggested-${NameKind}`;
export type LabelOptions = Partial<Record<LabelOption, boolean>> & {
  variants?: Record<number, boolean>;
};

// Only catalog reads have extra name forms. A custom plant is always just the
// grower's own label, even when it looks like a catalog name.
export function namesFor(plant: NamedPlant): CultivarNames {
  return plant.names ?? { listing: plant.name, additional: [] };
}

export const nameLabels = {
  cyrillic: 'Cyrillic',
  english: 'English translation',
  alias: 'Alias',
};

export function nameLabel(form: NameForm) {
  const label = nameLabels[form.kind];
  return form.suggested ? `Suggested ${label}` : label;
}

// Normalize for matching only. Never use these keys for display or identity.
export function searchKey(value: string) {
  return value
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[\s\p{Dash_Punctuation}'’‘`.^]+/gu, '');
}

export function matchName(plant: NamedPlant, key: string): NameMatch | null {
  if (!key) return null;
  const { listing, additional } = namesFor(plant);
  let best: NameMatch | null = null;
  function consider(text: string, form: NameForm | null) {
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

export function labelOption(form: NameForm): LabelOption {
  return form.suggested ? `suggested-${form.kind}` : form.kind;
}

function labelNames(plant: NamedPlant, selected: LabelOptions) {
  const { listing, additional } = namesFor(plant);
  const names: { listing: string } & Partial<Record<NameKind, string>> = { listing };
  for (const form of additional) {
    if (selected[labelOption(form)]) {
      const text = form.variant && plant.id && selected.variants?.[plant.id] ? form.variant : form.text;
      names[form.kind] = form.suggested ? `? ${text}` : text;
    }
  }
  return names;
}

export function labelLines(plant: NamedPlant, selected: LabelOptions) {
  return Object.values(labelNames(plant, selected));
}

export function labelCsv(plants: NamedPlant[], selected: LabelOptions, baseUrl: string) {
  const rows = [['name', 'alias', 'description', 'url', 'cyrillic', 'englishTranslation']];
  for (const plant of plants) {
    const { listing, alias = '', cyrillic = '', english = '' } = labelNames(plant, selected);
    rows.push([
      listing,
      alias,
      plant.description || '',
      plant.id ? `${baseUrl}/${plant.id}` : '',
      cyrillic,
      english,
    ]);
  }
  const escape = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  return '\uFEFF' + rows.map((row) => row.map(escape).join(',')).join('\r\n');
}
