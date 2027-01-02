import { createContext, useContext } from 'react';

export const InDialog = createContext(false);

// Let Base UI record the opener before it moves focus into the dialog.
// Outside a dialog, React can focus the control immediately on mount.
export function useInitialFocus(autoFocus?: boolean) {
  const dialog = useContext(InDialog);
  return {
    autoFocus: !dialog && autoFocus,
    'data-initial-focus': (dialog && autoFocus) || undefined,
  };
}
