import { useRetryCountdown } from '../hooks/useRetryCountdown.ts';
import StickyFormActions from './StickyFormActions.tsx';
import { fieldsChanged, useUnsavedChanges } from '../hooks/useUnsavedChanges.ts';
import { SwatchButton } from '../design-system/SwatchButton.tsx';
import type { PlantList } from '../../shared/api.ts';
import type { Lists, ListActions } from './props.ts';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../context/useAuth.ts';

import { useState, useRef } from 'react';
import { Alert, ConfirmDialog, Button, TextField, SwitchField } from '../design-system/index.ts';

const colorOptions = [
  { name: 'Green', value: '#4caf50' },
  { name: 'Blue', value: '#2196f3' },
  { name: 'Purple', value: '#9c27b0' },
  { name: 'Pink', value: '#e91e63' },
  { name: 'Orange', value: '#ff9800' },
  { name: 'Red', value: '#f44336' },
  { name: 'Teal', value: '#009688' },
  { name: 'Indigo', value: '#3f51b5' },
];

function initialFields(list?: PlantList) {
  return {
    name: list?.name || '',
    description: list?.description || '',
    color: list?.color || '#4caf50',
    isPublic: list?.isPublic || false,
  };
}

type Fields = ReturnType<typeof initialFields>;

function ListFieldsForm({
  wishlist,
  formData,
  setFormData,
}: {
  wishlist: boolean;
  formData: Fields;
  setFormData: (fields: Fields) => void;
}) {
  const handleChange = (field: 'name' | 'description') => (event: { target: { value: string } }) => {
    setFormData({ ...formData, [field]: event.target.value });
  };

  const handleTogglePublic = (event: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, isPublic: event.target.checked });
  };

  const handleColorSelect = (color: string) => {
    setFormData({ ...formData, color });
  };

  return (
    <div className="stack gap-16 mt-8">
      <TextField
        label="List Name"
        value={formData.name}
        onChange={handleChange('name')}
        required
        fullWidth
        disabled={wishlist}
        helperText={
          wishlist
            ? 'Wishlist cannot be renamed or deleted.'
            : "e.g., 'Planted May 2025', 'Grooming for Show'"
        }
        autoFocus={!wishlist}
      />

      <TextField
        label="Description (Optional)"
        value={formData.description}
        onChange={handleChange('description')}
        autoFocus={wishlist}
        multiline
        rows={2}
        fullWidth
        helperText="A brief description of this list"
      />

      <SwitchField
        checked={formData.isPublic}
        onChange={handleTogglePublic}
        label="Public List"
        description={formData.isPublic ? 'Other users can view this list' : 'Only you can see this list'}
      />

      <div>
        <p className="label gutter">List Color</p>
        <div className="row gap-8 wrap">
          {colorOptions.map((color) => (
            <SwatchButton
              key={color.value}
              label={color.name}
              color={color.value}
              selected={formData.color === color.value}
              onSelect={() => handleColorSelect(color.value)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

type EditorActions = Pick<Lists, 'saveList' | 'deleteList'> & Pick<ListActions, 'onAddToList'>;

export function ListEditorPage({ lists, ...actions }: EditorActions & { lists: PlantList[] }) {
  const { id } = useParams();
  const list = lists.find((item) => String(item.id) === id);
  if (id && !list) return <Alert severity="error">List not found</Alert>;
  return <Editor key={id ?? 'new'} list={list} {...actions} />;
}

function Editor({ list, saveList, deleteList, onAddToList }: EditorActions & { list?: PlantList }) {
  const { readOnly } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const form = useRef<HTMLFormElement>(null);
  const [partialList, setPartialList] = useState<number>();
  const [initial] = useState(() => initialFields(list));
  const [fields, setFields] = useState(initial);
  const dirty = !partialList && fieldsChanged(initial, fields);
  const { blocker, markSaved } = useUnsavedChanges(dirty);
  const { seconds, start } = useRetryCountdown();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const returnToSource = () =>
    state?.fromApp ? navigate(-1) : navigate(list ? `/list/${list.id}` : '/collections', { replace: true });

  const wishlist = list?.name === 'Wishlist';
  const canDelete = list && !wishlist;

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = fields.name.trim();
    if (!dirty || !name || saving || seconds || readOnly) return;
    setSaving(true);
    setError('');
    const result = await saveList({ ...fields, name }, list?.id);
    if (result.id === undefined) {
      setSaving(false);
      if (result.retryMs !== undefined) start(result.retryMs);
      else setError(result.error);
      return;
    }
    markSaved();
    if (list) {
      if (form.current) returnToSource();
      return;
    }
    if (state?.plantId) {
      const added = await onAddToList(result.id, state.plantId);
      if (!added) {
        setPartialList(result.id);
        return;
      }
      if (form.current) navigate(-1);
    } else if (form.current) {
      navigate('/list/' + result.id, { replace: true });
    }
  }

  if (partialList)
    return (
      <>
        <Alert severity="warning">List created, but the plant could not be added.</Alert>
        <Button onClick={() => navigate(`/list/${partialList}`, { replace: true })}>Open List</Button>
      </>
    );

  return (
    <>
      <form ref={form} onSubmit={submit} className="panel panel-flush">
        <div className="form-inset form-top">
          <h1 className="page-title gutter">{list ? 'Edit List' : 'New collection'}</h1>
          {!list && state?.plantId && (
            <p className="body-copy">Creating this list will add {state.plantName} to it.</p>
          )}
          {readOnly && <Alert severity="info">Reconnect to {list ? 'edit' : 'create'} a list.</Alert>}
          <fieldset disabled={saving || readOnly}>
            <ListFieldsForm
              wishlist={wishlist}
              formData={fields}
              setFormData={(next) => {
                setFields(next);
                setError('');
              }}
            />
          </fieldset>
          {canDelete && (
            <Button
              type="button"
              color="error"
              disabled={saving || readOnly}
              onClick={() => setConfirmingDelete(true)}
              className="mt-16"
            >
              Delete List
            </Button>
          )}
        </div>
        <StickyFormActions
          dirty={dirty}
          saving={saving}
          saveLabel={list ? 'Save Changes' : 'Create List'}
          disabled={readOnly || seconds > 0 || !fields.name.trim()}
          retrySeconds={seconds}
          error={error}
          onCancel={returnToSource}
          blocker={blocker}
        />
      </form>
      {canDelete && confirmingDelete && !readOnly && (
        <ConfirmDialog
          title="Delete list?"
          confirmLabel="Delete"
          destructive
          errorMessage="Could not delete the list. Please try again."
          onClose={() => setConfirmingDelete(false)}
          onConfirm={async () => {
            const deleted = await deleteList(list.id);
            if (deleted) markSaved();
            if (deleted && form.current) navigate('/collections', { replace: true });
            return deleted;
          }}
        >
          Delete <strong>{list.name}</strong>? This cannot be undone. Your plants, notes and other lists will
          be kept.
        </ConfirmDialog>
      )}
    </>
  );
}
