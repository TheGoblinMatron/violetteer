import type { PlantDetail, UserPlantFields, ListFields } from './api.ts';

export type Access = { account: string; full: boolean; expiresAt: string | null };
export type PhotoKey = { publicId: string; version: string };
export type Thumbnail = PhotoKey & {
  cultivar: string;
  thumbnailUrl: string | null;
  source: string;
  photographerName: string | null;
};
type Link = { publicId: string };
export type CatalogRow = Omit<PlantDetail, 'primaryPhoto' | 'photos'> &
  Link & {
    searchKeys: string[];
    primaryPhoto?: Link | null;
    recentRank?: number;
    popularityRank?: number;
  };
type SavedPlant = UserPlantFields & Link & { id: number; catalogPlant: Link | null };
type SavedList = ListFields &
  Link & {
    id: number;
    isDefault: boolean;
    createdAt: string;
    listPlants: { id: number; publicId: string; userPlant: Link }[];
  };
type Snapshot<Row> = { schemaVersion: 1; items: Row[]; etag?: string };
export type Datasets = {
  catalog: Snapshot<CatalogRow> & { full: boolean };
  collections: Snapshot<SavedList> & { plants: SavedPlant[] };
  wishlist: Snapshot<SavedList>;
  photos: Snapshot<Thumbnail>;
};
export type Records = Omit<Datasets, 'photos'> & {
  photos?: Datasets['photos'];
  meta: Access & { time: number; missingPhotoKeys?: string[] };
};
