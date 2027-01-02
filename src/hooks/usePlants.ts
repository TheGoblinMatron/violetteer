import type { CatalogPlant, Pagination } from '../../shared/api.ts';
import type { CultivarNames } from '../../shared/cultivarNames.ts';
import { useState, useRef, useCallback } from 'react';

import { useAuth } from '../context/useAuth.ts';

const API_URL = '/api';

export function usePlants() {
  const { catalogFetch } = useAuth();
  const [error, setError] = useState(false);
  const pageRequest = useRef(0);
  // Paginated catalog data
  const [catalogPlants, setCatalogPlants] = useState<CatalogPlant[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 0,
  });

  // All plants for autocomplete (lazy-loaded when needed)
  const [allPlants, setAllPlants] = useState<CatalogPlant[]>([]);
  const [suggestions, setSuggestions] = useState<'pending' | 'ready' | 'failed'>('pending');
  const allRequest = useRef<typeof catalogFetch | null>(null);

  /**
   * Fetch a specific page of catalog plants
   *
   * @param {number} page - Which page to fetch (1-indexed)
   * @param {string|string[]} filters - Optional search term(s)
   *   Can be a single string or an array of strings.
   *   Multiple filters are AND'd together (must match all).
   * @param {string} sortBy - Sort order: 'name', 'popularity', or 'recent'
   * @param {string[]} tags - Optional tag names to filter by (e.g., ['pink', 'blue'])
   *
   * WHY useCallback?
   * Without it, this function would be recreated on every render,
   * which would cause useEffect to re-run unnecessarily.
   */
  const fetchCatalogPage = useCallback(
    async (
      page = 1,
      filters: string[] | string = [],
      sortBy = 'popularity',
      tags: string[] | string = [],
      hasPhotosOnly = false,
    ) => {
      const request = ++pageRequest.current;
      try {
        // Normalize filters to array
        const filterArray = Array.isArray(filters) ? filters : filters ? [filters] : [];
        const tagArray = Array.isArray(tags) ? tags : tags ? [tags] : [];

        // Build URL with query parameters
        // Multiple filters are joined with commas for the backend
        const params = new URLSearchParams({
          page: page.toString(),
          limit: '50',
          sortBy,
          ...(filterArray.length > 0 && { search: filterArray.join(',') }),
          ...(tagArray.length > 0 && { tags: tagArray.join(',') }),
          ...(hasPhotosOnly && { hasPhotos: 'true' }),
        });

        const response = await catalogFetch(`${API_URL}/plants?${params}`);
        if (!response.ok) throw new Error('Catalog unavailable');
        const data: Pagination & { plants: CatalogPlant[] } = await response.json();
        if (request !== pageRequest.current) return;
        setError(false);

        // Update state with paginated data
        setCatalogPlants(data.plants);
        setPagination({
          page: data.page,
          limit: data.limit,
          total: data.total,
          totalPages: data.totalPages,
        });
      } catch {
        if (request !== pageRequest.current) return;
        setCatalogPlants([]);
        setError(true);
      }
    },
    [catalogFetch],
  );

  // Share one request across searches until the session or catalog changes.
  const fetchAllPlants = useCallback(async () => {
    if (allRequest.current === catalogFetch) return;
    allRequest.current = catalogFetch;
    setSuggestions('pending');
    try {
      const response = await catalogFetch(`${API_URL}/plants/all`);
      if (!response.ok) throw new Error('Catalog unavailable');
      const rows = await response.json();
      if (allRequest.current !== catalogFetch) return;
      setAllPlants(rows);
      setSuggestions('ready');
    } catch {
      if (allRequest.current !== catalogFetch) return;
      allRequest.current = null;
      setAllPlants([]);
      setSuggestions('failed');
    }
  }, [catalogFetch]);

  const savePlant = async (fields: Omit<CatalogPlant, 'id'>, id?: number) => {
    const url = id === undefined ? '/plants' : `/plants/${id}`;
    const response = await catalogFetch(API_URL + url, {
      method: id === undefined ? 'POST' : 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    });
    if (response.status === 409 && response.headers.get('X-Catalog-Conflict') === 'review') {
      const { error }: { error: string } = await response.json();
      return { error };
    }
    if (!response.ok) throw new Error('Failed to save cultivar');
    const saved: CatalogPlant = await response.json();
    // Catalog pages reload on navigation. Invalidate lazy autocomplete as well.
    allRequest.current = null;
    setSuggestions('pending');
    setAllPlants([]);
    return saved;
  };

  /**
   * Delete a plant from the catalog
   *
   * @param {number} plantId
   */
  const deletePlant = async (plantId: number) => {
    try {
      const response = await catalogFetch(`${API_URL}/plants/${plantId}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to delete plant');
      }

      // Remove from local state
      setCatalogPlants((prev) => prev.filter((p) => p.id !== plantId));
      setAllPlants((prev) => prev.filter((p) => p.id !== plantId));
      return true;
    } catch (error) {
      console.error('Error deleting plant:', error);
      return false;
    }
  };

  function applyReviewedNames(plantId: number, names: CultivarNames) {
    const update = (plants: CatalogPlant[]) =>
      plants.map((plant) => (plant.id === plantId ? { ...plant, names } : plant));
    setCatalogPlants(update);
    setAllPlants(update);
  }

  return {
    applyReviewedNames,
    // State
    catalogPlants,
    allPlants,
    error,
    allPlantsError: suggestions === 'failed',
    allPlantsLoading: suggestions === 'pending',

    // Pagination state and controls
    pagination, // { page, limit, total, totalPages }
    fetchCatalogPage, // (page, search) => void - fetch a specific page

    // Lazy-loading
    fetchAllPlants, // Call this when you need allPlants data

    // CRUD operations
    savePlant,
    deletePlant,
  };
}
