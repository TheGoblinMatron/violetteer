import type { Tag } from '../../shared/api.ts';
/**
 * useTags - Custom hook for fetching tag data
 *
 * Tags are used to categorize plants by attributes like color, bloom type, etc.
 * This hook fetches tags from the API, optionally filtered by category.
 */

import { useState, useEffect, useCallback } from 'react';

import { useAuth } from '../context/AuthContext.tsx';

const API_URL = '/api';

export function useTags(category: string | null = null) {
  const { catalogFetch, fullCatalog } = useAuth();
  const [tags, setTags] = useState<(Tag & { plantCount: number })[]>([]);
  const [loading, setLoading] = useState(true);

  /**
   * Fetch tags from the API
   * @param {string|null} category - Optional category to filter by (e.g., 'color')
   */
  const fetchTags = useCallback(async () => {
    setLoading(true);
    try {
      const params = category ? `?category=${category}` : '';
      const response = await catalogFetch(`${API_URL}/tags${params}`);
      if (!response.ok) throw new Error('Failed to load tags');
      const data: typeof tags = await response.json();
      setTags(data);
    } catch (error) {
      console.error('Error fetching tags:', error);
    } finally {
      setLoading(false);
    }
  }, [category, catalogFetch]);

  // Fetch tags on mount and when category changes
  useEffect(() => {
    if (fullCatalog) fetchTags();
  }, [fetchTags, fullCatalog]);

  return {
    tags,
    loading,
    refetch: fetchTags,
  };
}
