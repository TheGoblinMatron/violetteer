import type { PlantList, ListEntry, CatalogPlant } from '../../shared/api.ts';
import type { ListActions, UserPlants, AddPlants } from './props.ts';
// ListView.tsx - Display plants in a specific list
import pottedViolet from '../assets/potted-violet.svg';
import { EmptyState, IconButton, Button, Chip } from '../design-system/index.ts';
import { Earth, LockKeyhole, Pencil, Plus, Printer, Settings } from '../design-system/icons.ts';
import { useAuth } from '../context/useAuth.ts';
import { useMemo, useState } from 'react';
import PlantCard from './PlantCard.tsx';
import { useNavigate } from 'react-router';
import AddPlantToListDialog from './AddPlantToListDialog.tsx';
import PrintLabelsDialog from './PrintLabelsDialog.tsx';
import PrivateNoteEditor from './PrivateNoteEditor.tsx';

function plantDisplay({ userPlant }: ListEntry) {
  return (
    userPlant.catalogPlant ?? {
      name: userPlant.customName || 'Unavailable cultivar',
      hybridizer: userPlant.customHybridizer,
      habit: userPlant.customHabit,
      primaryPhoto: null,
    }
  );
}

function ListNotes({ entry, update }: { entry: ListEntry; update: UserPlants['updateUserPlant'] }) {
  const { readOnly } = useAuth();
  const [editing, setEditing] = useState(false);
  const { customNotes } = entry.userPlant;
  if (editing)
    return <PrivateNoteEditor plant={entry.userPlant} update={update} close={() => setEditing(false)} />;
  return (
    <div className="row gap-4" style={{ alignItems: 'flex-start' }}>
      <span
        className="caption muted wrap-text"
        style={{ flex: 1, whiteSpace: 'pre-wrap', fontStyle: customNotes ? 'normal' : 'italic' }}
      >
        {customNotes || 'No notes'}
      </span>
      <IconButton
        size="small"
        disabled={readOnly}
        aria-label="Edit plant notes"
        onClick={() => setEditing(true)}
        className="ml-4"
        style={{ padding: 2 }}
      >
        <Pencil size={14} />
      </IconButton>
    </div>
  );
}

export default function ListView({
  list,
  allPlants,
  onRemoveFromList,
  onUpdateUserPlant,
  allPlantsError,
  fetchAllPlants,
  onAddPlants,
  allPlantsLoading,
}: Pick<ListActions, 'onRemoveFromList'> & {
  allPlantsError: boolean;
  fetchAllPlants: () => Promise<void>;
  list: PlantList;
  allPlants: CatalogPlant[];
  allPlantsLoading: boolean;
  onUpdateUserPlant: UserPlants['updateUserPlant'];
  onAddPlants: AddPlants;
}) {
  const { fullCatalog, readOnly } = useAuth();
  const navigate = useNavigate();
  const editList = () => navigate(`/list/${list.id}/edit`, { state: { fromApp: true } });
  const [showAddPlantDialog, setShowAddPlantDialog] = useState(false);
  const [showPrintDialog, setShowPrintDialog] = useState(false);

  const labels = useMemo(
    () => (showPrintDialog ? list.listPlants.map(plantDisplay) : []),
    [showPrintDialog, list.listPlants],
  );
  const empty = list.listPlants.length === 0;
  const addButton = (
    <Button
      variant="primary"
      color="success"
      disabled={readOnly}
      onClick={() => setShowAddPlantDialog(true)}
      icon={<Plus />}
    >
      Add Plants
    </Button>
  );

  return (
    <>
      <div className="mb-24 row spread wrap center-items gap-12">
        <div>
          <div className="list-heading">
            <h1 className="section-title wrap-text">
              {list.name}
              {!empty && ` (${list.listPlants.length})`}
            </h1>
            <Chip
              icon={list.isPublic ? <Earth size={18} /> : <LockKeyhole size={18} />}
              label={list.isPublic ? 'Public' : 'Private'}
              size="small"
              color={list.isPublic ? 'primary' : 'default'}
              outlined
            />
            <IconButton size="small" disabled={readOnly} onClick={editList} title="Edit list settings">
              <Settings size={18} />
            </IconButton>
          </div>
          {list.description && <p className="detail muted">{list.description}</p>}
        </div>

        {!empty && (
          <div className="list-actions">
            {fullCatalog && (
              <Button
                variant="outline"
                disabled={readOnly}
                onClick={() => setShowPrintDialog(true)}
                icon={<Printer />}
              >
                Print Labels
              </Button>
            )}
            {addButton}
          </div>
        )}
      </div>
      {empty && (
        <EmptyState
          illustration={pottedViolet}
          title="Add your first plant"
          description="Find an African violet in the catalog or give an unidentified plant a name of your own."
          action={addButton}
        />
      )}
      <div className={empty ? undefined : 'plant-grid personal-grid'}>
        {list.listPlants.map((listPlant) => {
          return (
            <div key={listPlant.id} className="personal-plant">
              <div>
                <PlantCard
                  plant={plantDisplay(listPlant)}
                  onRemove={() => onRemoveFromList(list.id, listPlant.userPlantId)}
                />

                {listPlant.userPlant.sourceNotes && (
                  <p className="detail wrap-text">{listPlant.userPlant.sourceNotes}</p>
                )}
                {listPlant.userPlant.dateAcquired && (
                  <span className="caption">Acquired {listPlant.userPlant.dateAcquired.slice(0, 10)}</span>
                )}
              </div>
              <div className="plant-notes">
                <ListNotes entry={listPlant} update={onUpdateUserPlant} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Plant Dialog */}
      <AddPlantToListDialog
        open={showAddPlantDialog}
        list={list}
        allPlantsError={allPlantsError}
        fetchAllPlants={fetchAllPlants}
        allPlants={allPlants}
        allPlantsLoading={allPlantsLoading}
        onClose={() => setShowAddPlantDialog(false)}
        onAddPlants={onAddPlants}
      />

      {/* Print Labels Dialog */}
      {!empty && fullCatalog && (
        <PrintLabelsDialog open={showPrintDialog} onClose={() => setShowPrintDialog(false)} plants={labels} />
      )}
    </>
  );
}
