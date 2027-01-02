import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { PlantList, PlantDetail, UserPlant } from '../../shared/api.ts';
import { namesFor } from '../../shared/cultivarNames.ts';
import { useAuth } from '../context/useAuth.ts';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Paper,
  TextField,
  Typography,
} from '../design-system/index.ts';
import { Add, Favorite, FavoriteBorder, Search } from '../design-system/icons.ts';
import { SearchInput } from '../design-system/controls.ts';
import type { Lists, UserPlants } from './props.ts';
import './PersonalPlantPanel.css';

export type PersonalPlantProps = {
  lists: PlantList[];
  listsError: boolean;
  retry: () => void;
  onUpdateUserPlant: UserPlants['updateUserPlant'];
  getUserPlantForCatalogPlant: UserPlants['getUserPlantForCatalogPlant'];
  onSaveMemberships: Lists['saveMemberships'];
};

type Collection = { list: PlantList; selected: boolean };

function CollectionName({ list }: { list: PlantList }) {
  return (
    <span className="membership-name">
      <span style={{ backgroundColor: list.color || 'var(--plum)' }} />
      {list.name}
    </span>
  );
}

function PrivateNotes({
  plant,
  update,
  tracked,
}: {
  tracked: boolean;
  plant: UserPlant;
  update: PersonalPlantProps['onUpdateUserPlant'];
}) {
  const { readOnly } = useAuth();
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!tracked && !plant.customNotes && draft === undefined) return null;
  async function save() {
    setSaving(true);
    const saved = await update(plant.id, { customNotes: draft });
    setSaving(false);
    setFailed(!saved);
    if (saved) setDraft(undefined);
  }
  return (
    <>
      <Divider sx={{ my: 1.5 }} />
      <Typography component="h3" variant="subtitle2">
        My notes
      </Typography>
      {draft === undefined ? (
        <>
          {plant.customNotes && (
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mt: 0.5 }}>
              {plant.customNotes}
            </Typography>
          )}
          {!readOnly && (
            <Button size="small" onClick={() => setDraft(plant.customNotes ?? '')}>
              {plant.customNotes ? 'Edit notes' : 'Add a private note'}
            </Button>
          )}
        </>
      ) : (
        <>
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={2}
            maxRows={6}
            size="small"
            sx={{ my: 1 }}
            label="Private note"
            disabled={saving || readOnly}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {failed && <Alert severity="error">Could not save your note. Try again.</Alert>}
          <Button
            className="neutral-action"
            size="small"
            disabled={saving}
            onClick={() => {
              setDraft(undefined);
              setFailed(false);
            }}
          >
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            loading={saving}
            disabled={readOnly || draft === (plant.customNotes ?? '')}
            onClick={save}
          >
            Save
          </Button>
        </>
      )}
    </>
  );
}

function CollectionPicker({
  collections,
  plant,
  onSaveMemberships,
  close,
}: {
  collections: Collection[];
  plant: PlantDetail;
  onSaveMemberships: PersonalPlantProps['onSaveMemberships'];
  close: () => void;
}) {
  const navigate = useNavigate();
  const { readOnly } = useAuth();
  const [query, setQuery] = useState('');
  const [changes, setChanges] = useState(new Map<number, boolean>());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<number[]>([]);
  const search = query.trim().toLowerCase();
  const matches = collections.filter(({ list }) => list.name.toLowerCase().includes(search));
  const name = namesFor(plant).listing;
  async function save() {
    setSaving(true);
    const failures = await onSaveMemberships(plant.id, changes);
    if (!failures.length) return close();
    setSaving(false);
    setFailed(failures);
    setChanges(new Map([...changes].filter(([id]) => failures.includes(id))));
    setQuery('');
  }
  return (
    <Dialog
      open
      fullWidth
      maxWidth="xs"
      onClose={saving ? undefined : close}
      sx={{ '& .MuiDialog-container': { alignItems: { xs: 'flex-end', sm: 'center' } } }}
      slotProps={{
        paper: {
          sx: {
            m: { xs: 0, sm: 4 },
            width: { xs: '100%', sm: 'calc(100% - 64px)' },
            height: collections.length > 5 ? 'min(85dvh, 640px)' : undefined,
            maxHeight: 'min(85dvh, 640px)',
            borderRadius: { xs: '18px 18px 0 0', sm: '16px' },
          },
        },
      }}
    >
      <DialogTitle sx={{ pb: 0 }}>Manage collections</DialogTitle>
      <div className="membership-search">
        <Typography variant="body2" color="text.secondary" noWrap title={name}>
          {name}
        </Typography>
        <label className="search-field">
          <Search />
          <SearchInput
            autoFocus
            type="search"
            aria-label="Find a collection"
            placeholder="Find a collection"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <DialogContent dividers sx={{ px: 2, py: 1 }}>
        {matches.map(({ list, selected }) => (
          <label key={list.id} className="membership-option">
            <Checkbox
              checked={changes.get(list.id) ?? selected}
              disabled={saving || readOnly}
              onChange={(_, checked) => {
                const next = new Map(changes);
                if (checked === selected) next.delete(list.id);
                else next.set(list.id, checked);
                setChanges(next);
                setFailed(failed.filter((id) => id !== list.id));
              }}
            />
            <CollectionName list={list} />
          </label>
        ))}
        {!matches.length && (
          <Typography role="status" sx={{ p: 1 }}>
            {collections.length ? 'No matching collections.' : 'No collections yet.'}
          </Typography>
        )}
      </DialogContent>
      {failed.length > 0 && (
        <Alert severity="error">
          {failed.length} {failed.length === 1 ? 'change remains' : 'changes remain'} unsaved. Retry or cancel
          to keep only the saved changes.
        </Alert>
      )}
      {!readOnly && (
        <div className="membership-create">
          <Button
            startIcon={<Add />}
            disabled={saving || changes.size > 0}
            onClick={() =>
              navigate('/list/new', { state: { fromApp: true, plantId: plant.id, plantName: name } })
            }
          >
            New collection
          </Button>
          {changes.size > 0 && (
            <Typography variant="caption" color="text.secondary">
              Save changes before creating a collection.
            </Typography>
          )}
        </div>
      )}
      <DialogActions sx={{ px: 2, pb: 2 }}>
        <Button className="neutral-action" disabled={saving} onClick={close}>
          {readOnly ? 'Close' : 'Cancel'}
        </Button>
        {!readOnly && (
          <Button variant="contained" loading={saving} disabled={!changes.size} onClick={save}>
            {failed.length ? 'Retry' : 'Save'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export default function PersonalPlantPanel({
  plant,
  lists,
  listsError,
  retry,
  onSaveMemberships,
  onUpdateUserPlant,
  getUserPlantForCatalogPlant,
}: PersonalPlantProps & { plant: PlantDetail }) {
  const { readOnly } = useAuth();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const entries = lists.map((list) => ({
    list,
    entry: list.listPlants.find((item) => item.userPlant.catalogPlantId === plant.id),
  }));
  const wishlist = entries.find(({ list }) => list.name === 'Wishlist');
  const collections = entries
    .filter(({ list }) => list.name !== 'Wishlist')
    .map(({ list, entry }) => ({ list, selected: !!entry }))
    .sort(
      (a, b) =>
        Number(b.selected) - Number(a.selected) ||
        a.list.name.localeCompare(b.list.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
  const selected = collections.filter((item) => item.selected);
  const personal =
    getUserPlantForCatalogPlant(plant.id) ?? entries.find((item) => item.entry)?.entry?.userPlant;
  async function toggleWishlist() {
    if (!wishlist) return;
    setPending(true);
    setError(false);
    const failures = await onSaveMemberships(plant.id, new Map([[wishlist.list.id, !wishlist.entry]]));
    setError(failures.length > 0);
    setPending(false);
  }
  return (
    <Paper component="section" sx={{ p: 2, mb: 2 }}>
      <Typography component="h2" variant="h5" sx={{ mb: 1.5, color: 'var(--heading)' }}>
        My plants
      </Typography>
      {listsError ? (
        <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>
          Could not load collections.
        </Alert>
      ) : (
        <>
          {wishlist && (
            <Button
              fullWidth
              variant="outlined"
              startIcon={wishlist.entry ? <Favorite /> : <FavoriteBorder />}
              aria-pressed={!!wishlist.entry}
              disabled={readOnly}
              loading={pending}
              onClick={toggleWishlist}
            >
              {wishlist.entry ? 'On Wishlist' : 'Add to Wishlist'}
            </Button>
          )}
          {error && <Alert severity="error">Could not update Wishlist. Try again.</Alert>}
          {selected.length ? (
            <>
              <div className="membership-summary">
                <Typography variant="subtitle2">
                  In {selected.length} {selected.length === 1 ? 'collection' : 'collections'}
                </Typography>
                <Button size="small" disabled={pending} onClick={() => setOpen(true)}>
                  Manage
                </Button>
              </div>
              {selected.slice(0, 3).map(({ list }) => (
                <Link key={list.id} className="membership-link" to={`/list/${list.id}`}>
                  <CollectionName list={list} />
                </Link>
              ))}
              {selected.length > 3 && (
                <Button size="small" disabled={pending} onClick={() => setOpen(true)}>
                  +{selected.length - 3} more
                </Button>
              )}
            </>
          ) : (
            <Button
              fullWidth
              sx={{ mt: 1 }}
              variant="contained"
              startIcon={<Add />}
              disabled={pending || readOnly}
              onClick={() => setOpen(true)}
            >
              Add to collection
            </Button>
          )}
          {open && (
            <CollectionPicker
              collections={collections}
              plant={plant}
              onSaveMemberships={onSaveMemberships}
              close={() => setOpen(false)}
            />
          )}
        </>
      )}
      {personal && (
        <PrivateNotes
          tracked={entries.some((item) => item.entry)}
          key={personal.id}
          plant={personal}
          update={onUpdateUserPlant}
        />
      )}
    </Paper>
  );
}
