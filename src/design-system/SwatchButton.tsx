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
      sx={{
        width: 40,
        height: 40,
        borderRadius: 1,
        bgcolor: color,
        color: swatchForeground(color),
        '&:hover': { bgcolor: color, outline: '2px solid var(--stroke)', outlineOffset: 2 },
      }}
    >
      {selected && <Check />}
    </IconButton>
  );
}
