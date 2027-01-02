import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';

// These forms store flat snapshots of text and checkbox values.
export function fieldsChanged<T extends Record<string, string | boolean>>(initial: T, draft: T) {
  return Object.keys(initial).some((key) => initial[key] !== draft[key]);
}

export function useUnsavedChanges(dirty: boolean) {
  // A successful submit can navigate synchronously, before React renders again.
  const saved = useRef(false);
  const blocker = useBlocker(() => dirty && !saved.current);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      if (saved.current) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return {
    blocker,
    markSaved: () => {
      saved.current = true;
    },
  };
}
