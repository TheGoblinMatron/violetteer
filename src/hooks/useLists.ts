import type { PlantList, ListFields, UserPlant, UserPlantFields } from '../../shared/api.ts';
import { useUserPlants } from './useUserPlants.ts';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useAuth } from '../context/useAuth.ts';

const API_URL = '/api';

export function useLists() {
  const {
    findOrCreateUserPlant,
    createCustomUserPlant,
    getUserPlantForCatalogPlant,
    updateUserPlant: saveUserPlant,
  } = useUserPlants();
  const [lists, setLists] = useState<PlantList[]>([]);
  const { catalogFetch, isAuthenticated, loading: authLoading } = useAuth();
  const [error, setError] = useState(false);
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
      if (!response.ok) {
        if ([401, 403, 409].includes(response.status) && request === latestRead.current) setLists([]);
        throw new Error('Could not refresh lists');
      }
      const data: PlantList[] = await response.json();
      if (request !== latestRead.current) return;
      // Retry an overlapping read so other membership changes are not lost.
      return startedAt === revision.current ? data : read();
    }
    return read()
      .then((data) => {
        if (data && request === latestRead.current) {
          setLists(data);
          setError(false);
        }
      })
      .catch(() => {
        if (request === latestRead.current) setError(true);
      })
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
      const { id, dateAdded }: { id: number; dateAdded: string } = await response.json();
      const entry = { id, dateAdded, userPlantId: userPlant.id, userPlant };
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
  const removeUserPlantFromList = async (listId: number, userPlantId: number, refresh = true) => {
    try {
      const response = await catalogFetch(`${API_URL}/lists/${listId}/user-plants/${userPlantId}`, {
        method: 'DELETE',
      });
      if (!response.ok) return false;
      revision.current++;
      setLists((current) =>
        current.map((list) =>
          list.id === listId
            ? { ...list, listPlants: list.listPlants.filter((entry) => entry.userPlantId !== userPlantId) }
            : list,
        ),
      );
      if (refresh) void fetchLists();
      return true;
    } catch (error) {
      console.error('Error removing UserPlant from list:', error);
      return false;
    }
  };

  // Do not remove a plant from its original collections if a destination failed.
  // Each successful write refreshes offline data, so serialize requests and
  // refresh the list view once after all confirmed removals.
  async function saveMemberships(catalogId: number, changes: ReadonlyMap<number, boolean>) {
    const additions: number[] = [];
    const removals: number[] = [];
    for (const [id, add] of changes) (add ? additions : removals).push(id);
    const pending: number[] = [];
    if (additions.length) {
      const plant = await findOrCreateUserPlant(catalogId);
      if (!plant) return [...changes.keys()];
      for (const id of additions) if (!(await linkUserPlant(id, plant))) pending.push(id);
      if (pending.length) return [...pending, ...removals];
    }
    for (const id of removals) {
      const entry = lists
        .find((list) => list.id === id)
        ?.listPlants.find((item) => item.userPlant.catalogPlantId === catalogId);
      if (!entry || !(await removeUserPlantFromList(id, entry.userPlantId, false))) pending.push(id);
    }
    if (removals.length > pending.length) void fetchLists();
    return pending;
  }

  async function updateUserPlant(id: number, fields: Partial<UserPlantFields>) {
    const plant = await saveUserPlant(id, fields);
    if (!plant) return null;
    revision.current++;
    setLists((current) =>
      current.map((list) => ({
        ...list,
        listPlants: list.listPlants.map((entry) =>
          entry.userPlantId === plant.id ? { ...entry, userPlant: plant } : entry,
        ),
      })),
    );
    return plant;
  }

  return {
    findOrCreateUserPlant,
    createCustomUserPlant,
    getUserPlantForCatalogPlant,
    lists,
    loading,
    error,
    createList,
    updateList,
    deleteList,
    linkUserPlant,
    removeUserPlantFromList,
    saveMemberships,
    updateUserPlant,
    refetch: fetchLists,
  };
}
