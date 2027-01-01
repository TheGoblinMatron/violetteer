import { FieldSelect, SearchInput, FilterCheckbox } from '../design-system/controls.ts';
import type { CatalogPlant, Pagination as PageInfo } from '../../shared/api.ts';
import type { ListActions, Plants, UserPlants } from './props.ts';
import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Chip, IconButton, Pagination, Tooltip, useMediaQuery } from '../design-system/index.ts';
import {
  Add,
  Search,
  GridViewRounded,
  ViewListRounded,
  NotesRounded,
  TuneRounded,
  KeyboardArrowDownRounded,
  ChevronLeft,
  ChevronRight,
} from '../design-system/icons.ts';
import PlantFormDialog from './PlantFormDialog.tsx';
import PlantCard from './PlantCard.tsx';
import { useAuth } from '../context/useAuth.ts';
import { useTags } from '../hooks/useTags.ts';

export default function PlantCatalog({
  plants,
  error,
  lists,
  pagination, // { page, limit, total, totalPages }
  onPageChange, // (page, search) => void
  onAddToList,
  onRemoveFromList,
  getUserPlantForCatalogPlant,
}: ListActions & {
  plants: CatalogPlant[];
  error: boolean;
  pagination: PageInfo;
  onPageChange: Plants['fetchCatalogPage'];
  getUserPlantForCatalogPlant: UserPlants['getUserPlantForCatalogPlant'];
}) {
  const { isAdmin, fullCatalog } = useAuth();
  const [showAddDialog, setShowAddDialog] = useState(false);

  // Use URL search params to persist filter state across navigation
  const [searchParams, setSearchParams] = useSearchParams();

  const wide = useMediaQuery('(min-width: 900px)');
  const small = useMediaQuery('(max-width: 599px)');
  const narrowSearch = useMediaQuery('(max-width: 515px)');
  const [listView, setListView] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Parse state from URL search params
  const activeFilters = searchParams.get('q')?.split(',').filter(Boolean) || [];
  const sortBy = fullCatalog ? searchParams.get('sort') || 'popularity' : 'name';
  const hasPhotosOnly = fullCatalog && searchParams.get('photos') === 'true';
  const selectedTags = fullCatalog ? searchParams.get('tags')?.split(',').filter(Boolean) || [] : [];
  const currentPage = parseInt(searchParams.get('page') ?? '') || 1;

  const [searchInput, setSearchInput] = useState('');

  const [showDescriptions, setShowDescriptions] = useState(false);

  // Color tag filters
  const { tags: colorTags } = useTags('color');

  const filterCount = activeFilters.length + selectedTags.length + Number(hasPhotosOnly);

  /**
   * Update URL search params helper
   * Removes empty values to keep URL clean
   */
  const updateSearchParams = useCallback(
    (updates: Record<string, string | number | string[] | boolean | null>) => {
      setSearchParams(
        (prev) => {
          const newParams = new URLSearchParams(prev);
          Object.entries(updates).forEach(([key, value]) => {
            if (
              value === null ||
              value === undefined ||
              value === '' ||
              (Array.isArray(value) && value.length === 0) ||
              (key === 'sort' && value === 'popularity') ||
              (key === 'page' && value === 1) ||
              (key === 'photos' && value === false)
            ) {
              newParams.delete(key);
            } else if (Array.isArray(value)) {
              newParams.set(key, value.join(','));
            } else {
              newParams.set(key, String(value));
            }
          });
          return newParams;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Sync URL state with data fetching on mount and when URL changes
  useEffect(() => {
    onPageChange(currentPage, activeFilters, sortBy, selectedTags, hasPhotosOnly);
  }, [searchParams, onPageChange]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddPlant = () => {
    setShowAddDialog(false);
  };

  // Helper functions for list management
  const isPlantInList = (plantId: number, listId: number) => {
    const list = lists.find((l) => l.id === listId);
    return list?.listPlants?.some((lp) => lp.userPlant?.catalogPlantId === plantId) || false;
  };

  const handleToggleList = async (plantId: number, listId: number) => {
    if (isPlantInList(plantId, listId)) {
      const userPlant = getUserPlantForCatalogPlant(plantId);
      if (userPlant) await onRemoveFromList(listId, userPlant.id);
    } else {
      await onAddToList(listId, plantId);
    }
  };

  // Get default lists for quick actions
  const myCollectionList = lists.find((l) => l.name === 'My Collection');
  const wishlistList = lists.find((l) => l.name === 'Wishlist');

  const handlePageChange = (page: number) => {
    updateSearchParams({ page });
    // Scroll to top when changing pages for better UX
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /**
   * Handle sort order change
   */
  const handleSortChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    updateSearchParams({ sort: event.target.value, page: 1 });
  };

  /**
   * Toggle a color tag filter
   */
  const handleToggleTag = (tagName: string) => {
    const newTags = selectedTags.includes(tagName)
      ? selectedTags.filter((t) => t !== tagName)
      : [...selectedTags, tagName];
    updateSearchParams({ tags: newTags, page: 1 });
  };

  /**
   * Toggle "has photos only" filter
   */
  const handleToggleHasPhotos = () => {
    updateSearchParams({ photos: !hasPhotosOnly, page: 1 });
  };

  /**
   * Handle search - ADD the search input to active filters
   *
   * When searching, we:
   * 1. Add to the active filters array (shows as chip)
   * 2. Clear the input field (ready for next search)
   * 3. Update URL which triggers fetch via useEffect
   *
   * Multiple filters are AND'd together - results must match ALL terms.
   */
  const handleSearch = () => {
    const term = searchInput.trim();
    if (!term) return;

    // Don't add duplicate filters
    if (activeFilters.includes(term)) {
      setSearchInput('');
      return;
    }

    const newFilters = [...activeFilters, term];
    setSearchInput(''); // Clear input after applying
    updateSearchParams({ q: newFilters, page: 1 });
  };

  /**
   * Remove a specific filter (click X on chip)
   *
   * @param {string} filterToRemove - The filter term to remove
   */
  const handleRemoveFilter = (filterToRemove: string) => {
    const newFilters = activeFilters.filter((f) => f !== filterToRemove);
    updateSearchParams({ q: newFilters, page: 1 });
  };

  /**
   * Clear all filters at once (text filters and color tags)
   */
  const handleClearAllFilters = () => {
    updateSearchParams({ q: [], tags: [], photos: false, page: 1 });
  };

  return (
    <main
      className={fullCatalog ? 'catalog browse-width' : 'catalog browse-width identity-only'}
      aria-label="Browse plants"
    >
      <form
        className="plant-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          handleSearch();
        }}
      >
        <div className="search-field">
          <Search fontSize="small" />
          <SearchInput
            type="search"
            aria-label="Search names, Cyrillic, translations or aliases"
            placeholder={narrowSearch ? 'Name' : 'Name, Cyrillic, translation or alias'}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
          <Button variant="contained" type="submit" className="search-submit">
            Search
          </Button>
        </div>
        {fullCatalog && !wide && (
          <Button
            variant="outlined"
            type="button"
            className="filter-toggle"
            aria-expanded={filtersOpen}
            aria-controls="catalog-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <TuneRounded fontSize="small" /> Filters{filterCount > 0 && ` (${filterCount})`}
          </Button>
        )}
        {isAdmin && (
          <Button
            className="add-plant"
            type="button"
            startIcon={<Add />}
            onClick={() => setShowAddDialog(true)}
          >
            Add plant
          </Button>
        )}
      </form>

      {fullCatalog && (
        <aside id="catalog-filters" aria-label="Filter plants" hidden={!wide && !filtersOpen}>
          <div className="filter-heading">
            <TuneRounded fontSize="small" />
            <h2>Filters</h2>
            {filterCount > 0 && (
              <Button type="button" onClick={handleClearAllFilters}>
                Clear all
              </Button>
            )}
          </div>
          <fieldset>
            <legend>Bloom color</legend>
            <div className="color-options">
              {colorTags.map((tag) => (
                <label key={tag.id}>
                  <FilterCheckbox
                    type="checkbox"
                    checked={selectedTags.includes(tag.name)}
                    onChange={() => handleToggleTag(tag.name)}
                  />
                  <span className="color-swatch" style={{ backgroundColor: tag.color ?? undefined }} />
                  {tag.displayName}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="photo-option">
            <FilterCheckbox type="checkbox" checked={hasPhotosOnly} onChange={handleToggleHasPhotos} />
            With photos only
          </label>
        </aside>
      )}

      <section className="catalog-results" aria-label="Search results">
        <div className="results-toolbar">
          <strong role="status">
            {pagination.total.toLocaleString()} {pagination.total === 1 ? 'plant' : 'plants'}
          </strong>
          {filterCount > 0 && (
            <div className="applied-filters">
              {activeFilters.map((filter) => (
                <Chip key={filter} label={filter} size="small" onDelete={() => handleRemoveFilter(filter)} />
              ))}
              {selectedTags.map((tagName) => {
                const tag = colorTags.find((t) => t.name === tagName);
                return (
                  <Chip
                    key={`color-${tagName}`}
                    label={tag?.displayName || tagName}
                    icon={
                      <span className="color-swatch" style={{ backgroundColor: tag?.color ?? undefined }} />
                    }
                    size="small"
                    onDelete={() => handleToggleTag(tagName)}
                  />
                );
              })}
              {hasPhotosOnly && <Chip label="With photos" size="small" onDelete={handleToggleHasPhotos} />}
              {!wide && filterCount > 1 && (
                <Button type="button" onClick={handleClearAllFilters}>
                  Clear all
                </Button>
              )}
            </div>
          )}
          <div className="result-options">
            {fullCatalog && (
              <label className="plant-sort">
                <FieldSelect aria-label="Sort plants" value={sortBy} onChange={handleSortChange}>
                  <option value="popularity">Most popular</option>
                  <option value="name">A–Z</option>
                  <option value="recent">Recently added</option>
                </FieldSelect>
                <KeyboardArrowDownRounded fontSize="small" />
              </label>
            )}
            <div className="view-controls" role="group" aria-label="Results view">
              <Tooltip title="Grid view">
                <IconButton
                  aria-label="Grid view"
                  aria-pressed={!listView}
                  onClick={() => setListView(false)}
                >
                  <GridViewRounded fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="List view">
                <IconButton aria-label="List view" aria-pressed={listView} onClick={() => setListView(true)}>
                  <ViewListRounded fontSize="small" />
                </IconButton>
              </Tooltip>
              {fullCatalog && (
                <Tooltip title={showDescriptions ? 'Hide descriptions' : 'Show descriptions'}>
                  <IconButton
                    aria-label="Show descriptions"
                    aria-pressed={showDescriptions}
                    onClick={() => setShowDescriptions(!showDescriptions)}
                  >
                    <NotesRounded fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </div>
            {wide && pagination.totalPages > 1 && (
              <div className="page-stepper">
                <IconButton
                  size="small"
                  aria-label="Previous page"
                  disabled={currentPage <= 1}
                  onClick={() => handlePageChange(currentPage - 1)}
                >
                  <ChevronLeft fontSize="small" />
                </IconButton>
                {currentPage} / {pagination.totalPages}
                <IconButton
                  size="small"
                  aria-label="Next page"
                  disabled={currentPage >= pagination.totalPages}
                  onClick={() => handlePageChange(currentPage + 1)}
                >
                  <ChevronRight fontSize="small" />
                </IconButton>
              </div>
            )}
          </div>
        </div>

        <div className={listView ? 'plant-list' : 'plant-grid'}>
          {plants.map((plant) => (
            <PlantCard
              key={plant.id}
              plant={plant}
              searchTerms={activeFilters}
              verbose={showDescriptions || !fullCatalog}
              isOwned={myCollectionList && isPlantInList(plant.id, myCollectionList.id)}
              isWishlisted={wishlistList && isPlantInList(plant.id, wishlistList.id)}
              onToggleOwned={myCollectionList && (() => handleToggleList(plant.id, myCollectionList.id))}
              onToggleWishlist={wishlistList && (() => handleToggleList(plant.id, wishlistList.id))}
            />
          ))}
        </div>
        {error && (
          <div role="alert">
            Could not load the catalog.{' '}
            <Button
              onClick={() => onPageChange(currentPage, activeFilters, sortBy, selectedTags, hasPhotosOnly)}
            >
              Retry
            </Button>
          </div>
        )}
        {!error && plants.length === 0 && (
          <div className="empty-results">
            <h2>No cultivars found</h2>
            Try removing some filters or using different search terms.
            {filterCount > 0 && <Button onClick={handleClearAllFilters}>Clear all filters</Button>}
          </div>
        )}
        {pagination.totalPages > 1 && (
          <Pagination
            count={pagination.totalPages}
            page={currentPage}
            onChange={(_, page) => handlePageChange(page)}
            size={small ? 'small' : 'medium'}
            siblingCount={small ? 0 : 1}
            showFirstButton={!small}
            showLastButton={!small}
          />
        )}
      </section>
      <PlantFormDialog
        open={showAddDialog}
        plant={null}
        onClose={() => setShowAddDialog(false)}
        onSubmit={handleAddPlant}
      />
    </main>
  );
}
