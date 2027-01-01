import TextField, { type TextFieldProps } from '@mui/material/TextField';
import { alpha } from '@mui/material/styles';

type DateFieldProps = Omit<TextFieldProps, 'type' | 'slotProps' | 'select' | 'multiline' | 'value'> & {
  value: string;
};

export function DateField({ value, ...props }: DateFieldProps) {
  return (
    <TextField
      {...props}
      value={value}
      type="date"
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: {
          // Native date hints don't use ::placeholder. Match MUI's placeholder opacity.
          sx: value
            ? undefined
            : {
                '&:not(:focus):valid': {
                  color: ({ palette }) => alpha(palette.text.primary, palette.mode === 'light' ? 0.42 : 0.5),
                },
              },
        },
      }}
    />
  );
}
