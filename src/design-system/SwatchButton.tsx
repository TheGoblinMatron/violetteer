import { swatchForeground } from '../theme.ts';
import { Check } from './icons.ts';
import { IconButton } from './index.ts';

type SwatchProps = {
  label: string;
  color: string;
  selected: boolean;
  onSelect: () => void;
};

export function SwatchButton({ label, color, selected, onSelect }: SwatchProps) {
  return (
    <IconButton
      title={label}
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className="swatch"
      style={{ backgroundColor: color, color: swatchForeground(color) }}
    >
      {selected && <Check />}
    </IconButton>
  );
}
