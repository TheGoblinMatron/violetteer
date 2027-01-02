import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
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
  SearchField,
} from '../design-system/index.ts';
import { Heart, Plus } from '../design-system/icons.ts';
import type { Lists, UserPlants } from './props.ts';
import PrivateNoteEditor from './PrivateNoteEditor.tsx';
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
  const [editing, setEditing] = useState(false);
  if (!tracked && !plant.customNotes && !editing) return null;
  return (
    <>
      <Divider className="my-12" />
      <h3 className="label">My notes</h3>
      {!editing ? (
        <>
          {plant.customNotes && (
            <p className="detail wrap-text mt-4" style={{ whiteSpace: 'pre-wrap' }}>
              {plant.customNotes}
            </p>
          )}
          {!readOnly && (
            <Button size="small" onClick={() => setEditing(true)}>
              {plant.customNotes ? 'Edit notes' : 'Add a private note'}
            </Button>
          )}
        </>
      ) : (
        <PrivateNoteEditor plant={plant} update={update} close={() => setEditing(false)} />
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
      maxWidth="xs"
      onClose={saving ? undefined : close}
      className="membership-dialog"
      style={{ height: collections.length > 5 ? 'min(85dvh, 640px)' : undefined }}
    >
      <DialogTitle style={{ paddingBottom: 0 }}>Manage collections</DialogTitle>
      <div className="membership-search">
        <p title={name} className="detail truncate muted">
          {name}
        </p>
        <SearchField
          autoFocus
          label="Find a collection"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <DialogContent className="py-8" style={{ paddingInline: 16 }}>
        {matches.map(({ list, selected }) => (
          <label key={list.id} className="membership-option">
            <Checkbox
              checked={changes.get(list.id) ?? selected}
              disabled={saving || readOnly}
              onChange={(event) => {
                const checked = event.target.checked;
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
          <p role="status" className="body-copy p-8">
            {collections.length ? 'No matching collections.' : 'No collections yet.'}
          </p>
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
            disabled={saving || changes.size > 0}
            onClick={() =>
              navigate('/list/new', { state: { fromApp: true, plantId: plant.id, plantName: name } })
            }
            icon={<Plus />}
          >
            New collection
          </Button>
          {changes.size > 0 && (
            <span className="caption muted">Save changes before creating a collection.</span>
          )}
        </div>
      )}
      <DialogActions style={{ paddingInline: 16, paddingBottom: 16 }}>
        <Button className="neutral-action" disabled={saving} onClick={close}>
          {readOnly ? 'Close' : 'Cancel'}
        </Button>
        {!readOnly && (
          <Button variant="primary" loading={saving} disabled={!changes.size} onClick={save}>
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
    <section className="panel p-16 mb-16">
      <h2 className="section-title mb-12" style={{ color: 'var(--heading)' }}>
        My plants
      </h2>
      {listsError ? (
        <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>
          Could not load collections.
        </Alert>
      ) : (
        <>
          {wishlist && (
            <Button
              fullWidth
              variant="outline"
              aria-pressed={!!wishlist.entry}
              disabled={readOnly}
              loading={pending}
              onClick={toggleWishlist}
              icon={wishlist.entry ? <Heart fill="currentColor" /> : <Heart />}
            >
              {wishlist.entry ? 'On Wishlist' : 'Add to Wishlist'}
            </Button>
          )}
          {error && <Alert severity="error">Could not update Wishlist. Try again.</Alert>}
          {selected.length ? (
            <>
              <div className="membership-summary">
                <p className="label">
                  In {selected.length} {selected.length === 1 ? 'collection' : 'collections'}
                </p>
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
              variant="primary"
              disabled={pending || readOnly}
              onClick={() => setOpen(true)}
              icon={<Plus />}
              className="mt-8"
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
    </section>
  );
}
