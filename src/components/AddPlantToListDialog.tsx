import type { CatalogPlant } from '../../shared/api.ts';
import type { DialogProps, ListActions, CreateCustomPlant } from './props.ts';
import type { NameMatch } from '../../shared/cultivarNames.ts';
/**
 * AddPlantToListDialog - Quick add plants to a list
 *
 * Allows users to:
 * 1. Search and select from existing catalog plants
 * 2. Search and select from their own custom varieties
 * 3. Create a new custom variety (private to them)
 *
 * Custom varieties are NOT added to the public catalog - they're
 * private to the user. Later, users can request to contribute
 * their custom plant to the catalog for review.
 */
import { matchName, nameLabel, namesFor, searchKey } from '../../shared/cultivarNames.ts';
import { useAuth } from '../context/useAuth.ts';
import { useState, useMemo, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Typography,
  Divider,
  CircularProgress,
} from '../design-system/index.ts';
import { Person } from '../design-system/icons.ts';

export default function AddPlantToListDialog({
  open,
  listId,
  allPlants,
  allPlantsLoading,
  onClose,
  onAddExisting,
  onCreateNew,
}: DialogProps & {
  listId: number;
  allPlants: CatalogPlant[];
  allPlantsLoading: boolean;
  onAddExisting: ListActions['onAddToList'];
  onCreateNew: CreateCustomPlant;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showingSuggestions, setShowingSuggestions] = useState(false);

  const closeDialog = () => {
    setSearchQuery('');
    setShowingSuggestions(false);
    onClose();
  };

  // Free accounts can search supplemental fields, but only the catalog
  // identity can be returned. Never ship a hidden alias index to the client.
  const { fullCatalog, catalogFetch } = useAuth();
  const [remote, setRemote] = useState<{
    query: string;
    plants?: CatalogPlant[];
    total?: number;
    error?: boolean;
  } | null>(null);
  const query = !fullCatalog && open && showingSuggestions ? searchQuery.trim() : '';
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ search: query, limit: '5' });
        const response = await catalogFetch(`/api/plants?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const { plants, total }: { plants: CatalogPlant[]; total: number } = await response.json();
        if (!controller.signal.aborted) setRemote({ query, plants, total });
      } catch {
        if (!controller.signal.aborted) setRemote({ query, error: true });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [catalogFetch, query]);
  const waiting = allPlantsLoading || (query && remote?.query !== query);
  const failed = query && !waiting && remote?.error;
  const matches = useMemo<({ plant: CatalogPlant } & Partial<NameMatch>)[]>(() => {
    if (!fullCatalog)
      return remote?.query === query && remote.plants ? remote.plants.map((plant) => ({ plant })) : [];
    const key = searchKey(searchQuery);
    if (!key) return [];
    const results = [];
    for (const plant of allPlants) {
      const match = matchName(plant, key);
      if (match) results.push({ plant, ...match });
    }
    return results.sort(
      (a, b) => a.rank - b.rank || namesFor(a.plant).listing.localeCompare(namesFor(b.plant).listing),
    );
  }, [allPlants, searchQuery, fullCatalog, remote, query]);

  const suggestions = matches.slice(0, 5);
  const totalMatches = fullCatalog ? matches.length : (remote?.total ?? 0);
  const exactMatch = matches[0]?.rank === 0;
  const additionalMatches = totalMatches - suggestions.length;

  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value;
    setSearchQuery(value);
    setShowingSuggestions(value.trim().length > 0);
  };

  const handleSelectExisting = async (plant: CatalogPlant) => {
    await onAddExisting(listId, plant.id);
    closeDialog();
  };

  const handleCreateNew = () => {
    if (!searchQuery.trim()) {
      alert('Please enter a plant name');
      return;
    }

    // Create a new plant with minimal data
    onCreateNew(
      {
        customName: searchQuery.trim(),
      },
      listId,
    );

    closeDialog();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();

      if (waiting || failed || !showingSuggestions || event.nativeEvent.isComposing) return;
      // A handwritten label can match several cultivars. Never guess between them.
      if (totalMatches === 1 || (exactMatch && matches[1]?.rank !== 0)) {
        handleSelectExisting(matches[0].plant);
      } else if (!totalMatches && searchQuery.trim()) {
        handleCreateNew();
      }
    }
  };

  return (
    <Dialog
      open={open}
      onClose={closeDialog}
      maxWidth="sm"
      fullWidth
      slotProps={{ paper: { sx: { height: 600 } } }}
    >
      <DialogTitle sx={{ pb: 1 }}>Add Plant to List</DialogTitle>
      <DialogContent sx={{ pb: 2 }}>
        <TextField
          fullWidth
          size="small"
          label="Plant Name"
          value={searchQuery}
          onChange={handleSearchChange}
          onKeyDown={handleKeyDown}
          placeholder="Search or create..."
          autoFocus
          sx={{ mt: 1 }}
        />

        {failed && <p role="alert">Could not search the catalog. Try your search again.</p>}
        {showingSuggestions && !waiting && !failed && (
          <Box sx={{ mt: 1.5 }}>
            {suggestions.length > 0 ? (
              <>
                <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
                  {totalMatches === 1
                    ? '1 match'
                    : `${totalMatches} matches${additionalMatches > 0 ? ` (top 5)` : ''}`}
                </Typography>
                <List
                  dense
                  sx={{
                    bgcolor: 'background.paper',
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                    py: 0,
                  }}
                >
                  {suggestions.map(({ plant, form, text }, index) => (
                    <Box key={plant.id}>
                      {index > 0 && <Divider />}
                      <ListItem disablePadding>
                        <ListItemButton onClick={() => handleSelectExisting(plant)} sx={{ py: 0.75 }}>
                          <ListItemText
                            primary={
                              <span>
                                {namesFor(plant).listing} {plant.regNum && `(#${plant.regNum})`}
                              </span>
                            }
                            secondary={[
                              form && `${nameLabel(form)} · ${form.reviewed ? form.text : text}`,
                              plant.hybridizer || plant.habit,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                            slotProps={{ secondary: { variant: 'caption' } }}
                          />
                        </ListItemButton>
                      </ListItem>
                    </Box>
                  ))}
                </List>

                {additionalMatches > 0 && (
                  <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                    +{additionalMatches} more — refine your search
                  </Typography>
                )}

                {!exactMatch && (
                  <Button
                    size="small"
                    variant="text"
                    color="primary"
                    startIcon={<Person sx={{ fontSize: 16 }} />}
                    onClick={handleCreateNew}
                    sx={{ mt: 1, textTransform: 'none' }}
                  >
                    Create "{searchQuery}" as custom variety
                  </Button>
                )}
              </>
            ) : (
              <Box sx={{ py: 1.5, px: 2, textAlign: 'center', bgcolor: 'background.inset', borderRadius: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  No matches found
                </Typography>
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<Person sx={{ fontSize: 16 }} />}
                  onClick={handleCreateNew}
                  sx={{ mt: 1 }}
                >
                  Create "{searchQuery}"
                </Button>
              </Box>
            )}
          </Box>
        )}

        {waiting && (
          <Box
            sx={{
              mt: 1.5,
              py: 1,
              px: 2,
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              bgcolor: 'background.inset',
              borderRadius: 1,
            }}
          >
            <CircularProgress size={16} />
            <Typography variant="caption" color="text.secondary">
              Loading catalog...
            </Typography>
          </Box>
        )}

        {!showingSuggestions && !allPlantsLoading && (
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
            Search by catalog name, Cyrillic, translation or alias, or add a custom plant.
          </Typography>
        )}
      </DialogContent>
      <DialogActions sx={{ pt: 0 }}>
        <Button className="neutral-action" size="small" onClick={closeDialog}>
          Cancel
        </Button>
      </DialogActions>
    </Dialog>
  );
}
