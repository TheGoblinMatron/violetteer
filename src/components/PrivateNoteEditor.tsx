import { useState } from 'react';
import type { UserPlant } from '../../shared/api.ts';
import { useAuth } from '../context/useAuth.ts';
import { Alert, Button, TextField } from '../design-system/index.ts';
import type { UserPlants } from './props.ts';

export default function PrivateNoteEditor({
  plant,
  update,
  close,
}: {
  plant: UserPlant;
  update: UserPlants['updateUserPlant'];
  close: () => void;
}) {
  const { readOnly } = useAuth();
  const [draft, setDraft] = useState(plant.customNotes ?? '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    setSaving(true);
    const saved = await update(plant.id, { customNotes: draft });
    setSaving(false);
    setFailed(!saved);
    if (saved) close();
  }
  return (
    <>
      <TextField
        autoFocus
        fullWidth
        multiline
        size="small"
        label="Private note"
        disabled={saving || readOnly}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={2}
        className="my-8"
      />
      {failed && <Alert severity="error">Could not save your note. Try again.</Alert>}
      <Button className="neutral-action" size="small" disabled={saving} onClick={close}>
        Cancel
      </Button>
      <Button
        size="small"
        variant="primary"
        loading={saving}
        disabled={readOnly || draft === (plant.customNotes ?? '')}
        onClick={save}
      >
        Save
      </Button>
    </>
  );
}
