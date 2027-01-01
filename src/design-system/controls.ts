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
export const FieldSelect = styled('select')(field, { cursor: 'pointer' });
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
