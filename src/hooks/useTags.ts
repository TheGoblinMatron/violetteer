import type { Tag } from '../../shared/api.ts';
/**
 * useTags - Custom hook for fetching tag data
 *
 * Tags are used to categorize plants by attributes like color, bloom type, etc.
 * This hook fetches tags from the API, optionally filtered by category.
 */

import { useState, useEffect, useCallback } from 'react';

import { useAuth } from '../context/useAuth.ts';

const API_URL = '/api';

export function useTags(category: string | null = null) {
  const { catalogFetch, fullCatalog } = useAuth();
  const [tags, setTags] = useState<(Tag & { plantCount: number })[]>([]);
  const [loadedCategory, setLoadedCategory] = useState<string | null | undefined>();

  /**
   * Fetch tags from the API
   * @param {string|null} category - Optional category to filter by (e.g., 'color')
   */
  const fetchTags = useCallback(async () => {
    const params = category ? `?category=${category}` : '';
    return catalogFetch(`${API_URL}/tags${params}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Failed to load tags');
        const data: typeof tags = await response.json();
        setTags(data);
      })
      .catch((error) => {
        console.error('Error fetching tags:', error);
      })
      .finally(() => {
        setLoadedCategory(category);
      });
  }, [category, catalogFetch]);

  // Fetch tags on mount and when category changes
  useEffect(() => {
    if (fullCatalog) fetchTags();
  }, [fetchTags, fullCatalog]);

  return {
    tags,
    loading: loadedCategory !== category,
    refetch: () => {
      setLoadedCategory(undefined);
      return fetchTags();
    },
  };
}
