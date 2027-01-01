import type { UserPlant, UserPlantFields } from '../../shared/api.ts';
/**
 * useUserPlants - Hook for managing the current user's UserPlant records
 *
 * A UserPlant is the user's personal instance of a violet — either linked
 * to a catalog variety (catalogPlantId set) or a fully custom entry.
 *
 * This hook:
 * - Loads all UserPlants for the logged-in user on mount
 * - Provides find-or-create for catalog plants (avoids duplicates)
 * - Provides create for custom plants
 * - Provides update and delete
 * - Provides a lookup helper for components that know a catalog Plant ID
 */

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/useAuth.ts';

const API_URL = '/api';

export function useUserPlants() {
  const [userPlants, setUserPlants] = useState<UserPlant[]>([]);
  const { catalogFetch, isAuthenticated, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(isAuthenticated);

  const fetchUserPlants = useCallback(async () => {
    if (!isAuthenticated) return;
    return catalogFetch(`${API_URL}/user-plants`)
      .then(async (response) => {
        if (response.ok) {
          const data: UserPlant[] = await response.json();
          setUserPlants(data);
        } else {
          setUserPlants([]);
        }
      })
      .catch((error) => {
        setUserPlants([]);
        console.error('Error fetching user plants:', error);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [isAuthenticated, catalogFetch]);

  useEffect(() => {
    if (!authLoading) fetchUserPlants();
  }, [authLoading, fetchUserPlants]);

  /**
   * Find an existing UserPlant for a catalog variety, or create one if absent.
   * Returns the UserPlant object.
   */
  const findOrCreateUserPlant = async (catalogPlantId: number) => {
    // Check local state first to avoid a network round-trip
    const existing = userPlants.find((up) => up.catalogPlantId === catalogPlantId);
    if (existing) return existing;

    try {
      const response = await catalogFetch(`${API_URL}/user-plants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogPlantId }),
      });
      if (!response.ok) throw new Error('Failed to create UserPlant');
      const userPlant: UserPlant = await response.json();
      setUserPlants((prev) => [...prev, userPlant]);
      return userPlant;
    } catch (error) {
      console.error('Error finding/creating UserPlant:', error);
      return null;
    }
  };

  /**
   * Create a custom UserPlant with no catalog link.
   */
  const createCustomUserPlant = async (customData: Partial<UserPlantFields>) => {
    try {
      const response = await catalogFetch(`${API_URL}/user-plants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(customData),
      });
      if (!response.ok) throw new Error('Failed to create custom UserPlant');
      const userPlant: UserPlant = await response.json();
      setUserPlants((prev) => [...prev, userPlant]);
      return userPlant;
    } catch (error) {
      console.error('Error creating custom UserPlant:', error);
      return null;
    }
  };

  /**
   * Update a UserPlant's notes or other personal fields.
   */
  const updateUserPlant = async (userPlantId: number, data: Partial<UserPlantFields>) => {
    try {
      const response = await catalogFetch(`${API_URL}/user-plants/${userPlantId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error('Failed to update UserPlant');
      const updated: UserPlant = await response.json();
      setUserPlants((prev) => prev.map((up) => (up.id === updated.id ? updated : up)));
      return updated;
    } catch (error) {
      console.error('Error updating UserPlant:', error);
      return null;
    }
  };

  /**
   * Delete a UserPlant. This also removes it from all lists (cascade).
   */
  const deleteUserPlant = async (userPlantId: number) => {
    try {
      const response = await catalogFetch(`${API_URL}/user-plants/${userPlantId}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete UserPlant');
      setUserPlants((prev) => prev.filter((up) => up.id !== userPlantId));
    } catch (error) {
      console.error('Error deleting UserPlant:', error);
    }
  };

  /**
   * Look up a UserPlant by catalog Plant ID. Returns undefined if not found.
   * Use this when you know the catalog plant and want to check if the user owns it.
   */
  const getUserPlantForCatalogPlant = (catalogPlantId: number) =>
    userPlants.find((up) => up.catalogPlantId === catalogPlantId);

  return {
    userPlants,
    loading,
    findOrCreateUserPlant,
    createCustomUserPlant,
    updateUserPlant,
    deleteUserPlant,
    getUserPlantForCatalogPlant,
    refetch: () => {
      if (isAuthenticated) setLoading(true);
      return fetchUserPlants();
    },
  };
}
