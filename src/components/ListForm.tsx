import StickyFormActions from './StickyFormActions.tsx';
import { fieldsChanged, useUnsavedChanges } from '../hooks/useUnsavedChanges.ts';
import { SwatchButton } from '../design-system/SwatchButton.tsx';
import type { PlantList } from '../../shared/api.ts';
import type { Lists, ListActions } from './props.ts';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/useAuth.ts';

import { useState, useRef } from 'react';
import {
  Alert,
  ConfirmDialog,
  Container,
  Paper,
  Button,
  TextField,
  Box,
  Typography,
  FormControlLabel,
  Switch,
} from '../design-system/index.ts';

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
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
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

      <FormControlLabel
        control={<Switch checked={formData.isPublic} onChange={handleTogglePublic} color="primary" />}
        label={
          <Box>
            <Typography variant="body2">Public List</Typography>
            <Typography variant="caption" color="text.secondary">
              {formData.isPublic ? 'Other users can view this list' : 'Only you can see this list'}
            </Typography>
          </Box>
        }
      />

      <Box>
        <Typography variant="subtitle2" gutterBottom>
          List Color
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {colorOptions.map((color) => (
            <SwatchButton
              key={color.value}
              label={color.name}
              color={color.value}
              selected={formData.color === color.value}
              onSelect={() => handleColorSelect(color.value)}
            />
          ))}
        </Box>
      </Box>
    </Box>
  );
}

type EditorActions = Pick<Lists, 'createList' | 'updateList' | 'deleteList'> &
  Pick<ListActions, 'onAddToList'>;

export function ListEditorPage({ lists, ...actions }: EditorActions & { lists: PlantList[] }) {
  const { id } = useParams();
  const list = lists.find((item) => String(item.id) === id);
  if (id && !list) return <Alert severity="error">List not found</Alert>;
  return <Editor key={id ?? 'new'} list={list} {...actions} />;
}

function Editor({
  list,
  createList,
  updateList,
  deleteList,
  onAddToList,
}: EditorActions & { list?: PlantList }) {
  const { readOnly } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const form = useRef<HTMLFormElement>(null);
  const [partialList, setPartialList] = useState<number>();
  const [initial] = useState(() => initialFields(list));
  const [fields, setFields] = useState(initial);
  const dirty = !partialList && fieldsChanged(initial, fields);
  const { blocker, markSaved } = useUnsavedChanges(dirty);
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
    if (!dirty || !name || saving || readOnly) return;
    setSaving(true);
    setError('');
    if (list) {
      if (await updateList({ ...fields, name, id: list.id })) {
        markSaved();
        if (form.current) returnToSource();
      } else {
        setError('Could not save changes. Check that the name is unique and try again.');
        setSaving(false);
      }
      return;
    }
    const created = await createList({ ...fields, name });
    if (!created) {
      setSaving(false);
      setError('Could not create the list. Check that the name is unique and try again.');
      return;
    }
    markSaved();
    if (state?.plantId) {
      const added = await onAddToList(created.id, state.plantId);
      if (!added) {
        setPartialList(created.id);
        return;
      }
      if (form.current) navigate(-1);
    } else if (form.current) {
      navigate('/list/' + created.id, { replace: true });
    }
  }

  if (partialList)
    return (
      <Container maxWidth="sm">
        <Alert severity="warning">List created, but the plant could not be added.</Alert>
        <Button onClick={() => navigate(`/list/${partialList}`, { replace: true })}>Open List</Button>
      </Container>
    );

  return (
    <Container maxWidth="sm">
      <Paper component="form" ref={form} onSubmit={submit}>
        <Box sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 3 } }}>
          <Typography component="h1" variant="h4" gutterBottom>
            {list ? 'Edit List' : 'New collection'}
          </Typography>
          {!list && state?.plantId && (
            <Typography>Creating this list will add {state.plantName} to it.</Typography>
          )}
          {readOnly && <Alert severity="info">Reconnect to {list ? 'edit' : 'create'} a list.</Alert>}
          <Box component="fieldset" disabled={saving || readOnly} sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}>
            <ListFieldsForm
              wishlist={wishlist}
              formData={fields}
              setFormData={(next) => {
                setFields(next);
                setError('');
              }}
            />
          </Box>
          {canDelete && (
            <Button
              type="button"
              color="error"
              disabled={saving || readOnly}
              onClick={() => setConfirmingDelete(true)}
              sx={{ mt: 2 }}
            >
              Delete List
            </Button>
          )}
        </Box>
        <StickyFormActions
          dirty={dirty}
          saving={saving}
          saveLabel={list ? 'Save Changes' : 'Create List'}
          disabled={readOnly || !fields.name.trim()}
          error={error}
          onCancel={returnToSource}
          blocker={blocker}
        />
      </Paper>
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
    </Container>
  );
}
