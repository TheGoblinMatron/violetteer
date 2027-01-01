import type { PlantList, UserPlantFields } from '../../shared/api.ts';
import type { useLists } from '../hooks/useLists.ts';
import type { usePlants } from '../hooks/usePlants.ts';
import type { useUserPlants } from '../hooks/useUserPlants.ts';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
}

export type Lists = ReturnType<typeof useLists>;
export type Plants = ReturnType<typeof usePlants>;
export type UserPlants = ReturnType<typeof useUserPlants>;

export interface ListActions {
  lists: PlantList[];
  onAddToList: (listId: number, catalogPlantId: number) => Promise<boolean>;
  onRemoveFromList: (listId: number, userPlantId: number) => void;
}

export type CreateCustomPlant = (data: Partial<UserPlantFields>, listId: number) => Promise<void>;
