import type { CatalogPlant, PlantList } from '../../shared/api.ts';
import type { DialogProps, AddPlants, PlantChoice } from './props.ts';
import type { NameMatch } from '../../shared/cultivarNames.ts';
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
  Checkbox,
  Chip,
  Typography,
  Alert,
  CircularProgress,
} from '../design-system/index.ts';
import PlantPhoto from './PlantPhoto.tsx';

const limit = 12;
const choiceKey = (choice: PlantChoice) => choice.catalogId ?? `custom:${choice.name.toLowerCase()}`;
const catalogChoice = (plant: CatalogPlant): PlantChoice => ({
  catalogId: plant.id,
  name: namesFor(plant).listing + (plant.regNum ? ` (#${plant.regNum})` : ''),
});

function suggestionHeading(query: string, total: number, fullCatalog: boolean) {
  if (!query) {
    if (!total) return 'No suggestions available. Search to add a custom plant.';
    return fullCatalog ? 'Popular plants' : 'Browse plants';
  }
  if (!total) return 'No matches found';
  return total === 1 ? '1 match' : `${total} matches`;
}

export default function AddPlantToListDialog({
  open,
  list,
  allPlants,
  allPlantsLoading,
  allPlantsError,
  fetchAllPlants,
  onClose,
  onAddPlants,
}: DialogProps & {
  list: PlantList;
  allPlants: CatalogPlant[];
  allPlantsLoading: boolean;
  allPlantsError: boolean;
  fetchAllPlants: () => Promise<void>;
  onAddPlants: AddPlants;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const query = searchQuery.trim();
  const [selected, setSelected] = useState<PlantChoice[]>([]);
  const [saving, setSaving] = useState(false);
  const [failedChoices, setFailedChoices] = useState<PlantChoice[]>([]);
  const [retry, setRetry] = useState(0);
  const { fullCatalog, catalogFetch, readOnly } = useAuth();
  const [remote, setRemote] = useState<{
    query: string;
    plants?: CatalogPlant[];
    total?: number;
    error?: boolean;
  } | null>(null);

  const localSearch = fullCatalog && !!query;
  // Defaults follow the catalog’s ranking for this account.
  // Identity-only accounts search supplemental names on the server.
  useEffect(() => {
    if (!open || localSearch) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams({ search: query, limit: String(limit) });
          if (!query && fullCatalog) params.set('sortBy', 'popularity');
          const response = await catalogFetch(`/api/plants?${params}`, { signal: controller.signal });
          if (!response.ok) throw new Error();
          const { plants, total }: { plants: CatalogPlant[]; total: number } = await response.json();
          if (!controller.signal.aborted) setRemote({ query, plants, total });
        } catch {
          if (!controller.signal.aborted) setRemote({ query, error: true });
        }
      },
      query ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [catalogFetch, query, open, localSearch, fullCatalog, retry]);

  const existing = useMemo(
    () => new Set(list.listPlants.map((entry) => entry.userPlant.catalogPlantId)),
    [list.listPlants],
  );
  const waiting = localSearch ? allPlantsLoading : remote?.query !== query;
  const failed = localSearch ? allPlantsError : remote?.error;
  const matches = useMemo<({ plant: CatalogPlant } & Partial<NameMatch>)[]>(() => {
    if (!open) return [];
    if (!localSearch)
      return remote?.query === query && remote.plants ? remote.plants.map((plant) => ({ plant })) : [];
    const key = searchKey(query);
    if (!key) return [];
    const results = [];
    for (const plant of allPlants) {
      const match = matchName(plant, key);
      if (match) results.push({ plant, ...match });
    }
    return results.sort(
      (a, b) => a.rank - b.rank || namesFor(a.plant).listing.localeCompare(namesFor(b.plant).listing),
    );
  }, [allPlants, localSearch, remote, query, open]);

  const total = localSearch ? matches.length : (remote?.total ?? 0);
  const exact = matches[0]?.rank === 0;
  const custom = { name: query };
  const hasChoice = (choice: PlantChoice) => selected.some((item) => choiceKey(item) === choiceKey(choice));
  function toggle(choice: PlantChoice) {
    const previous = failedChoices.find((item) => choiceKey(item) === choiceKey(choice));
    setSelected(
      hasChoice(choice)
        ? selected.filter((item) => choiceKey(item) !== choiceKey(choice))
        : [...selected, previous ?? choice],
    );
  }

  function closeDialog() {
    setSelected([]);
    setSearchQuery('');
    setRemote(null);
    setFailedChoices([]);
    onClose();
  }

  async function save() {
    if (!selected.length || saving || readOnly) return;
    setSaving(true);
    try {
      const remaining = await onAddPlants(list.id, selected);
      if (!remaining.length) return closeDialog();
      setSelected(remaining);
      setFailedChoices(remaining);
    } finally {
      setSaving(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (waiting || failed || !query || saving) return;
    // Never guess between equally good matches or commit from the search field.
    if (total === 1 || (exact && matches[1]?.rank !== 0)) {
      const plant = matches[0].plant;
      if (!existing.has(plant.id)) toggle(catalogChoice(plant));
    } else if (!total) toggle(custom);
  }

  function option(choice: PlantChoice, detail?: string, photo?: CatalogPlant['primaryPhoto']) {
    const included = choice.catalogId !== undefined && existing.has(choice.catalogId);
    const checked = hasChoice(choice);
    return (
      <Box
        component="label"
        key={choiceKey(choice)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          p: 0.75,
          borderRadius: 1,
          cursor: included || saving ? 'default' : 'pointer',
          bgcolor: checked ? 'action.selected' : undefined,
          '&:hover': { bgcolor: 'action.hover' },
          '&:focus-within': { outline: '2px solid var(--plum)', outlineOffset: -2 },
        }}
      >
        <Checkbox
          size="small"
          checked={included || checked}
          disabled={included || saving}
          onChange={() => toggle(choice)}
        />
        <PlantPhoto compact photo={fullCatalog ? photo : null} />
        <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
          <Typography component="span" variant="body2" sx={{ display: 'block', fontWeight: 600 }}>
            {choice.catalogId === undefined ? `Create “${choice.name}” as a custom plant` : choice.name}
          </Typography>
          {(included || detail) && (
            <Typography component="span" variant="caption" color="text.secondary">
              {included ? 'Already in this list' : detail}
            </Typography>
          )}
        </Box>
      </Box>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : closeDialog}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            height: 600,
            mx: { xs: 1.5, sm: 4 },
            width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
          },
        },
      }}
    >
      <DialogTitle sx={{ pb: 1 }}>Add Plants to List</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', pb: 1 }}>
        <TextField
          fullWidth
          size="small"
          label="Plant Name"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search or create…"
          autoFocus
          disabled={saving}
          sx={{ mt: 1 }}
        />
        {selected.length > 0 && (
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 0.75,
              mt: 1.5,
              maxHeight: 58,
              overflowY: 'auto',
              flexShrink: 0,
            }}
          >
            {selected.map((choice) => (
              <Chip
                key={choiceKey(choice)}
                size="small"
                color="primary"
                variant="outlined"
                label={choice.catalogId === undefined ? `${choice.name} · Custom` : choice.name}
                disabled={saving}
                onDelete={() => toggle(choice)}
              />
            ))}
          </Box>
        )}
        {!saving && failedChoices.some(hasChoice) && (
          <Alert severity="error" sx={{ mt: 1 }}>
            Some plants couldn’t be added. Press OK to retry.
          </Alert>
        )}
        <Box key={query} sx={{ mt: 1.5, overflowY: 'auto' }}>
          {waiting ? (
            <CircularProgress size={20} aria-label="Loading catalog" />
          ) : failed ? (
            <Alert
              severity="error"
              action={
                <Button
                  onClick={() => {
                    if (localSearch) void fetchAllPlants();
                    else {
                      setRemote(null);
                      setRetry((value) => value + 1);
                    }
                  }}
                >
                  Retry
                </Button>
              }
            >
              Could not load catalog suggestions.
            </Alert>
          ) : (
            <>
              <Typography component="p" variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
                {suggestionHeading(query, total, fullCatalog)}
              </Typography>
              {matches
                .slice(0, limit)
                .map(({ plant, form, text }) =>
                  option(
                    catalogChoice(plant),
                    [
                      form && `${nameLabel(form)} · ${form.reviewed ? form.text : text}`,
                      plant.hybridizer || plant.habit,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                    plant.primaryPhoto,
                  ),
                )}
              {query && total > limit && (
                <Typography variant="caption" color="text.secondary">
                  Showing the first {limit}. Refine your search for more.
                </Typography>
              )}
              {query && !exact && option(custom)}
            </>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: { xs: 1.5, sm: 3 }, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <Typography variant="body2" role="status" sx={{ mr: 'auto' }}>
          {saving ? 'Adding…' : `${selected.length} selected`}
        </Typography>
        <Button className="neutral-action" disabled={saving} onClick={closeDialog}>
          Cancel
        </Button>
        <Button disabled={!selected.length || saving || readOnly} variant="contained" onClick={save}>
          OK
        </Button>
      </DialogActions>
    </Dialog>
  );
}
