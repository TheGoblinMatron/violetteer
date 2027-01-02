import type { PlantList, ListFields, UserPlant } from '../../shared/api.ts';
/**
 * useLists - Custom hook for managing user lists
 *
 * After the UserPlant refactor, lists contain UserPlant records rather than
 * Plant records directly. Key changes from the old version:
 *
 * - linkUserPlant(listId, userPlant) — apply a confirmed membership
 * - removeUserPlantFromList(listId, userPlantId) — replaces removeFromList
 * - updateNotes is removed — notes now live on UserPlant (use useUserPlants.updateUserPlant)
 * - getListsForPlant(catalogPlantId) still works but now looks through userPlant.catalogPlantId
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { useAuth } from '../context/useAuth.ts';

const API_URL = '/api';

export function useLists() {
  const [lists, setLists] = useState<PlantList[]>([]);
  const { catalogFetch, isAuthenticated, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(isAuthenticated);

  // A read started before a successful write must not roll back the local result.
  const revision = useRef(0);
  const latestRead = useRef(0);
  const fetchLists = useCallback(async () => {
    if (!isAuthenticated) return;
    const request = ++latestRead.current;
    async function read(): Promise<PlantList[] | undefined> {
      const startedAt = revision.current;
      const response = await catalogFetch(`${API_URL}/lists`);
      if (response.status >= 500) throw new Error('Could not refresh lists');
      const data: PlantList[] = response.ok ? await response.json() : [];
      if (request !== latestRead.current) return;
      // Retry an overlapping read so other membership changes are not lost.
      return startedAt === revision.current ? data : read();
    }
    return read()
      .then((data) => {
        if (data && request === latestRead.current) setLists(data);
      })
      .catch((error) => console.error('Error fetching lists:', error))
      .finally(() => setLoading(false));
  }, [isAuthenticated, catalogFetch]);

  useEffect(() => {
    if (!authLoading) fetchLists();
  }, [authLoading, fetchLists]);

  const createList = async (listData: ListFields) => {
    try {
      const response = await catalogFetch(`${API_URL}/lists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(listData),
      });
      if (!response.ok) throw new Error('Failed to create list');
      const newList: PlantList = await response.json();
      // A post-write snapshot refresh can already have loaded this list.
      revision.current++;
      setLists((prev) => (prev.some((list) => list.id === newList.id) ? prev : [...prev, newList]));
      return newList;
    } catch (error) {
      console.error('Error creating list:', error);
      return null;
    }
  };

  const updateList = async (listData: ListFields & { id: number }) => {
    try {
      const response = await catalogFetch(`${API_URL}/lists/${listData.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(listData),
      });
      if (!response.ok) throw new Error('Failed to update list');
      const updated: ListFields = await response.json();
      revision.current++;
      setLists((prev) => prev.map((list) => (list.id === listData.id ? { ...list, ...updated } : list)));
      return true;
    } catch (error) {
      console.error('Error updating list:', error);
      return false;
    }
  };

  const deleteList = async (listId: number) => {
    try {
      const response = await catalogFetch(`${API_URL}/lists/${listId}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete list');
      revision.current++;
      setLists((prev) => prev.filter((list) => list.id !== listId));
      return true;
    } catch (error) {
      console.error('Error deleting list:', error);
      return false;
    }
  };

  // Use the membership returned by the POST. Its nested userPlant lacks
  // catalog details, so retain the account-scoped plant we already loaded.
  const linkUserPlant = async (listId: number, userPlant: UserPlant) => {
    try {
      const response = await catalogFetch(`${API_URL}/lists/${listId}/user-plants/${userPlant.id}`, {
        method: 'POST',
      });
      if (!response.ok) return false;
      const { id }: { id: number } = await response.json();
      const entry = { id, userPlantId: userPlant.id, userPlant };
      revision.current++;
      setLists((current) =>
        current.map((list) =>
          list.id !== listId || list.listPlants.some((item) => item.id === id)
            ? list
            : { ...list, listPlants: [...list.listPlants, entry] },
        ),
      );
      return true;
    } catch (error) {
      console.error('Error adding UserPlant to list:', error);
      return false;
    }
  };

  /**
   * Remove a UserPlant from a list.
   * The UserPlant record itself is preserved — only the list membership is removed.
   * @param {number} listId
   * @param {number} userPlantId — the UserPlant.id (not a catalog Plant.id)
   */
  const removeUserPlantFromList = async (listId: number, userPlantId: number) => {
    try {
      const response = await catalogFetch(`${API_URL}/lists/${listId}/user-plants/${userPlantId}`, {
        method: 'DELETE',
      });
      if (!response.ok) return false;
      // The DELETE is complete. Keep navigation available while the list refreshes.
      void fetchLists();
      return true;
    } catch (error) {
      console.error('Error removing UserPlant from list:', error);
      return false;
    }
  };

  /**
   * Find which lists contain a specific catalog plant.
   * Looks through listPlant.userPlant.catalogPlantId to find matches.
   * @param {number} catalogPlantId — a catalog Plant.id
   * @returns {number[]} array of list IDs
   */
  const getListsForPlant = (catalogPlantId: number) => {
    return lists
      .filter((list) => list.listPlants?.some((lp) => lp.userPlant?.catalogPlantId === catalogPlantId))
      .map((list) => list.id);
  };

  /**
   * Find the UserPlant entry for a catalog plant within a specific list.
   * Returns the listPlant object (which contains userPlant) or undefined.
   */
  const getListPlantForCatalogPlant = (listId: number, catalogPlantId: number) => {
    const list = lists.find((l) => l.id === listId);
    return list?.listPlants?.find((lp) => lp.userPlant?.catalogPlantId === catalogPlantId);
  };

  return {
    lists,
    loading,
    createList,
    updateList,
    deleteList,
    linkUserPlant,
    removeUserPlantFromList,
    getListsForPlant,
    getListPlantForCatalogPlant,
    refetch: fetchLists,
  };
}
