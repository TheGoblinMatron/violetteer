import { Link } from 'react-router';
import type { Photo, PlantList } from '../../shared/api.ts';
import { useAuth } from '../context/useAuth.ts';
import { Alert, Button, EmptyState, SearchField } from '../design-system/index.ts';
import { FieldSelect } from '../design-system/controls.ts';
import { ChevronRight, Earth, LockKeyhole, Plus } from '../design-system/icons.ts';
import pottedViolet from '../assets/potted-violet.svg';
import PlantPhoto from './PlantPhoto.tsx';
import './CollectionGallery.css';

function collectionPreview(list: PlantList) {
  const photos: Photo[] = [];
  let recent = list.updatedAt ?? '';
  for (const { dateAdded, userPlant } of list.listPlants) {
    if (dateAdded && dateAdded > recent) recent = dateAdded;
    const photo = userPlant.catalogPlant?.primaryPhoto;
    if (photo && photos.length < 3) photos.push(photo);
  }
  return { list, photos, recent };
}

function CollectionCard({ list, photos }: ReturnType<typeof collectionPreview>) {
  const count = list.listPlants.length;
  return (
    <Link className="collection-card" to={`/list/${list.id}`}>
      <div className="collection-cover" aria-hidden="true">
        {photos.length ? (
          photos.map((photo, index) => <PlantPhoto key={index} photo={photo} />)
        ) : (
          <img src={pottedViolet} alt="" />
        )}
      </div>
      <div className="collection-info">
        <div>
          <h2>
            {list.color && <span style={{ backgroundColor: list.color }} />}
            {list.name}
          </h2>
          <div className="collection-meta">
            {list.isPublic ? <Earth /> : <LockKeyhole />}
            {list.isPublic ? 'Public' : 'Private'} · {count} {count === 1 ? 'plant' : 'plants'}
          </div>
        </div>
        <ChevronRight />
      </div>
    </Link>
  );
}

type Filters = { query: string; byName: boolean };
type Props = {
  lists: PlantList[];
  error: boolean;
  retry: () => void;
  filters: Filters;
  onFilter: (next: Filters) => void;
};

export default function CollectionGallery({
  lists,
  error,
  retry,
  filters: { query, byName },
  onFilter,
}: Props) {
  const { readOnly } = useAuth();
  const collections = lists.filter((list) => list.name !== 'Wishlist');
  const search = query.trim().toLowerCase();
  const matches = collections
    .filter((list) => list.name.toLowerCase().includes(search))
    .map(collectionPreview)
    .sort(
      (a, b) =>
        (!byName && b.recent.localeCompare(a.recent)) ||
        a.list.name.localeCompare(b.list.name, undefined, { numeric: true, sensitivity: 'base' }),
    );

  return (
    <main className="collection-gallery">
      <div className="collection-bar">
        <h1 className="page-title responsive-title">Collections</h1>
        {!readOnly && !error && (
          <Button to="/list/new" state={{ fromApp: true }} variant="primary" icon={<Plus />}>
            New collection
          </Button>
        )}
      </div>
      {error ? (
        <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>
          Could not load collections.
        </Alert>
      ) : !collections.length ? (
        <EmptyState
          illustration={pottedViolet}
          title="No collections yet"
          description={
            readOnly
              ? 'Go online to create a collection.'
              : 'Create your first collection to keep track of the plants you grow.'
          }
        />
      ) : (
        <>
          <div className="collection-bar">
            <SearchField
              label="Find a collection"
              value={query}
              onChange={(event) => onFilter({ query: event.target.value, byName })}
            />
            <FieldSelect
              aria-label="Sort collections"
              value={byName ? 'name' : ''}
              onChange={(event) => onFilter({ query, byName: event.target.value === 'name' })}
            >
              <option value="">Recent</option>
              <option value="name">A–Z</option>
            </FieldSelect>
          </div>
          {matches.length ? (
            <div className="collection-grid">
              {matches.map((preview) => (
                <CollectionCard key={preview.list.id} {...preview} />
              ))}
            </div>
          ) : (
            <div role="status">
              No matching collections.{' '}
              <Button onClick={() => onFilter({ query: '', byName })}>Clear search</Button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
