import type { ComponentProps } from 'react';

// The visible trigger is a labelled Button or IconButton.
export function FileInput(props: Omit<ComponentProps<'input'>, 'type' | 'hidden'>) {
  return <input {...props} hidden type="file" />;
}
