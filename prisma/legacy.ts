// Historical inputs for the disabled generators and one-time migrations.
// These describe earlier schema versions only. They do not extend the current client.
import type { Plant, Prisma, PrismaClient } from '@prisma/client';

export interface PhotoUrls {
  main: string[];
  thumb: string[];
}
export type PhotoMapping = Record<string, PhotoUrls>;
export type PhotoFiles = Record<string, { letter: string; filename: string; path: string }[]>;

interface PhotoColumns {
  imageUrl: string | null;
  thumbnailUrl: string | null;
  featuredPhotos: string[];
}

export interface LegacyPhotos {
  updateMany(args: { where: { recNum: number }; data: PhotoColumns }): Promise<unknown>;
  count(args: { where: { imageUrl: { not: null }; primaryPhotoId: null } }): Promise<number>;
  findMany(args: {
    where: { id: { gt: number } };
    select: Record<keyof PhotoColumns | 'id' | 'primaryPhotoId', true>;
    orderBy: { id: 'asc' };
    take: number;
  }): Promise<(Pick<Plant, 'id' | 'primaryPhotoId'> & PhotoColumns)[]>;
  findMany(args: {
    where: { primaryPhotoId: { not: null } };
    select: { id: true; imageUrl: true; primaryPhoto: { select: { imageUrl: true } } };
    take: number;
  }): Promise<{ id: number; imageUrl: string | null; primaryPhoto: { imageUrl: string } | null }[]>;
}

interface LegacyEntry {
  listId: number;
  plantId: number;
  notes?: string | null;
  dateAdded?: Date;
}

export type GeneratorClient = Omit<PrismaClient, 'listPlant' | 'plant'> & {
  listPlant: Pick<PrismaClient['listPlant'], 'deleteMany' | 'count'> & {
    create(args: { data: LegacyEntry }): Promise<unknown>;
    createMany(args: { data: LegacyEntry[] }): Promise<unknown>;
  };
  plant: Omit<PrismaClient['plant'], 'create' | 'findMany' | 'count'> & {
    create(args: { data: Prisma.PlantCreateInput & { isInCatalog: boolean } }): Promise<Plant>;
    findMany(
      args: Omit<Prisma.PlantFindManyArgs, 'where'> & {
        where?: Prisma.PlantWhereInput & { isInCatalog?: boolean };
      },
    ): Promise<Plant[]>;
    count(args?: { where: { imageUrl: { not: null } } }): Promise<number>;
  };
};
