import { styled } from '@mui/material/styles';

const field = {
  border: '1px solid var(--stroke)',
  borderRadius: 8,
  color: 'var(--ink)',
  background: 'var(--surface)',
  padding: '9px 12px',
  font: 'inherit',
  minWidth: 0,
  boxSizing: 'border-box',
  '&:disabled': { opacity: 0.58 },
} as const;

export const FieldInput = styled('input')(field);
export const FieldSelect = styled('select')(field, ({ theme }) => ({
  appearance: 'none',
  cursor: 'pointer',
  paddingRight: 38,
  textOverflow: 'ellipsis',
  backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="m5 8 5 5 5-5" fill="none" stroke="${theme.palette.text.secondary}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  )}")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 10px center',
  backgroundSize: '18px',
  '&:hover:enabled, &:focus-visible': { borderColor: 'var(--plum)' },
  '&:disabled': { cursor: 'default' },
  '@media (forced-colors: active)': { appearance: 'auto', backgroundImage: 'none' },
}));
export const SearchInput = styled('input')({
  background: 'transparent',
  font: 'inherit',
  fontSize: '0.95rem',
  color: 'var(--ink)',
  border: 0,
  padding: 0,
  minWidth: 0,
  '&::placeholder': { color: 'var(--muted)', opacity: 1 },
});
export const FilterCheckbox = styled('input')({
  accentColor: 'var(--plum)',
  margin: 0,
  width: 16,
  height: 16,
  cursor: 'pointer',
});

// Multi-line choices keep block content and native form/ref semantics.
export const ChoiceButton = styled('button')(field, {
  cursor: 'pointer',
  textAlign: 'left',
  '&:disabled': { cursor: 'default' },
  '&:hover:enabled, &[aria-pressed="true"]': {
    borderColor: 'var(--plum)',
    background: 'var(--wash)',
    color: 'var(--plum)',
  },
  '&:focus-visible': { outlineOffset: -3 },
});
