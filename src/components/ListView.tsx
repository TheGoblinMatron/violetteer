import type { PlantList, ListFields, ListEntry, CatalogPlant, UserPlantFields } from '../../shared/api.ts';
import type { ListActions, Lists, UserPlants, CreateCustomPlant } from './props.ts';
// ListView.tsx - Display plants in a specific list
import { Container, Typography, Box, IconButton, TextField, Button, Chip } from '../design-system/index.ts';
import { Close, Edit, Save, Cancel, Public, Lock, Settings, Add, Print } from '../design-system/icons.ts';
import { useAuth } from '../context/useAuth.ts';
import { useState } from 'react';
import PlantCard from './PlantCard.tsx';
import CreateListDialog from './CreateListDialog.tsx';
import AddPlantToListDialog from './AddPlantToListDialog.tsx';
import PrintLabelsDialog from './PrintLabelsDialog.tsx';

export default function ListView({
  list,
  allPlants,
  onRemoveFromList,
  onUpdateUserPlant,
  onAddToList,
  onUpdateList,
  onDeleteList,
  onCreateCustomPlant,
  lists,
  allPlantsLoading,
}: ListActions & {
  list: PlantList;
  allPlants: CatalogPlant[];
  allPlantsLoading: boolean;
  onUpdateUserPlant: UserPlants['updateUserPlant'];
  onUpdateList: Lists['updateList'];
  onDeleteList: Lists['deleteList'];
  onCreateCustomPlant: CreateCustomPlant;
}) {
  const { fullCatalog, readOnly } = useAuth();
  const [editingNotes, setEditingNotes] = useState<Record<number, boolean>>({});
  const [notesValues, setNotesValues] = useState<Record<number, string>>({});
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showAddPlantDialog, setShowAddPlantDialog] = useState(false);
  const [showPrintDialog, setShowPrintDialog] = useState(false);

  // Note: allPlantsLoading is passed to AddPlantToListDialog for showing
  // a loading state in the autocomplete. The list content itself (from
  // list.listPlants) is already loaded via the lists API.

  if (!list || !list.listPlants) {
    return (
      <Container maxWidth="lg">
        <Typography variant="h5" color="text.secondary">
          List not found
        </Typography>
      </Container>
    );
  }

  const handleStartEditNotes = (listPlantId: number, currentNotes: string | null) => {
    setEditingNotes({ ...editingNotes, [listPlantId]: true });
    setNotesValues({ ...notesValues, [listPlantId]: currentNotes || '' });
  };

  const handleSaveNotes = async (listId: number, plantId: number, listPlantId: number) => {
    const list = lists.find((l) => l.id === listId);
    const listPlant = list?.listPlants?.find((lp) => lp.id === listPlantId);
    if (listPlant?.userPlant) {
      await onUpdateUserPlant(listPlant.userPlant.id, { customNotes: notesValues[listPlantId] });
    }
    setEditingNotes({ ...editingNotes, [listPlantId]: false });
  };

  const handleCancelEdit = (listPlantId: number) => {
    setEditingNotes({ ...editingNotes, [listPlantId]: false });
  };

  const handleUpdateList = async (listData: ListFields & { id: number }) => {
    await onUpdateList(listData);
    setShowEditDialog(false);
  };

  const handleAddPlantClick = () => {
    setShowAddPlantDialog(true);
  };

  const handleAddExisting = async (listId: number, catalogPlantId: number) => {
    await onAddToList(listId, catalogPlantId);
  };

  const handleCreateNew = async (customData: Partial<UserPlantFields>, listId: number) => {
    await onCreateCustomPlant(customData, listId);
  };

  if (list.listPlants.length === 0) {
    return (
      <Container maxWidth="lg">
        <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
              <Typography variant="h5" color="text.secondary">
                {list.name}
              </Typography>
              <Chip
                icon={list.isPublic ? <Public fontSize="small" /> : <Lock fontSize="small" />}
                label={list.isPublic ? 'Public' : 'Private'}
                size="small"
                variant="outlined"
                color={list.isPublic ? 'primary' : 'default'}
              />
              <IconButton
                size="small"
                disabled={readOnly}
                onClick={() => setShowEditDialog(true)}
                title="Edit list settings"
              >
                <Settings fontSize="small" />
              </IconButton>
            </Box>
            {list.description && (
              <Typography variant="body2" color="text.secondary">
                {list.description}
              </Typography>
            )}
          </Box>

          <Button
            variant="contained"
            color="success"
            startIcon={<Add />}
            disabled={readOnly}
            onClick={handleAddPlantClick}
          >
            Add Plants
          </Button>
        </Box>

        <Typography variant="body1" color="text.secondary">
          This list is empty. Add some plants to get started!
        </Typography>

        {/* Edit List Dialog */}
        <CreateListDialog
          open={showEditDialog}
          list={list}
          onClose={() => setShowEditDialog(false)}
          onSubmit={handleUpdateList}
          onDelete={onDeleteList}
        />

        {/* Add Plant Dialog */}
        <AddPlantToListDialog
          open={showAddPlantDialog}
          listId={list.id}
          allPlants={allPlants}
          allPlantsLoading={allPlantsLoading}
          onClose={() => setShowAddPlantDialog(false)}
          onAddExisting={handleAddExisting}
          onCreateNew={handleCreateNew}
        />
      </Container>
    );
  }

  return (
    <Container maxWidth="lg">
      <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
            <Typography variant="h5" color="text.secondary">
              {list.name} ({list.listPlants.length})
            </Typography>
            <Chip
              icon={list.isPublic ? <Public fontSize="small" /> : <Lock fontSize="small" />}
              label={list.isPublic ? 'Public' : 'Private'}
              size="small"
              variant="outlined"
              color={list.isPublic ? 'primary' : 'default'}
            />
            <IconButton
              size="small"
              disabled={readOnly}
              onClick={() => setShowEditDialog(true)}
              title="Edit list settings"
            >
              <Settings fontSize="small" />
            </IconButton>
          </Box>
          {list.description && (
            <Typography variant="body2" color="text.secondary">
              {list.description}
            </Typography>
          )}
        </Box>

        <Box sx={{ display: 'flex', gap: 1 }}>
          {fullCatalog && (
            <Button
              variant="outlined"
              startIcon={<Print />}
              disabled={readOnly}
              onClick={() => setShowPrintDialog(true)}
            >
              Print Labels
            </Button>
          )}
          <Button
            variant="contained"
            color="success"
            startIcon={<Add />}
            disabled={readOnly}
            onClick={handleAddPlantClick}
          >
            Add Plants
          </Button>
        </Box>
      </Box>

      <div className="plant-grid personal-grid">
        {list.listPlants.map((listPlant) => {
          const getPlantDisplay = (lp: ListEntry) =>
            lp.userPlant.catalogPlant ?? {
              name: lp.userPlant.customName || 'Unavailable cultivar',
              hybridizer: lp.userPlant.customHybridizer,
              habit: lp.userPlant.customHabit,
              primaryPhoto: null,
            };
          const plantDisplay = getPlantDisplay(listPlant);
          const customNotes = listPlant.userPlant?.customNotes;
          return (
            <Box key={listPlant.id}>
              <PlantCard
                plant={plantDisplay}
                onRemove={() => onRemoveFromList(list.id, listPlant.userPlantId)}
              />

              {listPlant.userPlant.sourceNotes && (
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                  {listPlant.userPlant.sourceNotes}
                </Typography>
              )}
              {listPlant.userPlant.dateAcquired && (
                <Typography variant="caption">
                  Acquired {listPlant.userPlant.dateAcquired.slice(0, 10)}
                </Typography>
              )}
              <Box sx={{ mt: 1, p: 1, bgcolor: 'background.inset', borderRadius: 1 }}>
                {editingNotes[listPlant.id] ? (
                  <Box>
                    <TextField
                      autoFocus
                      slotProps={{ htmlInput: { 'aria-label': 'Plant notes' } }}
                      fullWidth
                      multiline
                      rows={2}
                      value={notesValues[listPlant.id] || ''}
                      onChange={(e) => setNotesValues({ ...notesValues, [listPlant.id]: e.target.value })}
                      placeholder="Add notes..."
                      size="small"
                      sx={{ mb: 0.5 }}
                    />
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      <Button
                        size="small"
                        variant="contained"
                        disabled={readOnly}
                        onClick={() => handleSaveNotes(list.id, listPlant.userPlantId, listPlant.id)}
                        sx={{ minWidth: 0, px: 1.5 }}
                      >
                        Save
                      </Button>
                      <Button
                        size="small"
                        disabled={readOnly}
                        onClick={() => handleCancelEdit(listPlant.id)}
                        sx={{ minWidth: 0, px: 1 }}
                      >
                        Cancel
                      </Button>
                    </Box>
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ flex: 1, overflowWrap: 'anywhere', fontStyle: customNotes ? 'normal' : 'italic' }}
                    >
                      {customNotes || 'No notes'}
                    </Typography>
                    <IconButton
                      size="small"
                      disabled={readOnly}
                      aria-label="Edit plant notes"
                      onClick={() => handleStartEditNotes(listPlant.id, customNotes)}
                      sx={{ p: 0.25, ml: 0.5 }}
                    >
                      <Edit sx={{ fontSize: 14 }} />
                    </IconButton>
                  </Box>
                )}
              </Box>
            </Box>
          );
        })}
      </div>

      {/* Edit List Dialog */}
      <CreateListDialog
        open={showEditDialog}
        list={list}
        onClose={() => setShowEditDialog(false)}
        onSubmit={handleUpdateList}
      />

      {/* Add Plant Dialog */}
      <AddPlantToListDialog
        open={showAddPlantDialog}
        listId={list.id}
        allPlants={allPlants}
        allPlantsLoading={allPlantsLoading}
        onClose={() => setShowAddPlantDialog(false)}
        onAddExisting={handleAddExisting}
        onCreateNew={handleCreateNew}
      />

      {/* Print Labels Dialog */}
      {fullCatalog && (
        <PrintLabelsDialog
          open={showPrintDialog}
          onClose={() => setShowPrintDialog(false)}
          plants={list.listPlants.map(
            (lp) =>
              lp.userPlant.catalogPlant ?? {
                name: lp.userPlant.customName || 'Unavailable cultivar',
                hybridizer: lp.userPlant.customHybridizer,
                habit: lp.userPlant.customHabit,
                primaryPhoto: null,
              },
          )}
        />
      )}
    </Container>
  );
}
