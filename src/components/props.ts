import type { PlantList, UserPlant } from '../../shared/api.ts';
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

export interface PlantChoice {
  name: string;
  catalogId?: number;
  // Reuse a created personal plant if only the membership request failed.
  userPlant?: UserPlant;
}

export type AddPlants = (listId: number, choices: PlantChoice[]) => Promise<PlantChoice[]>;
