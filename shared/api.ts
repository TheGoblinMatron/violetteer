import type { NamedPlant, NameForm, CultivarNames } from './cultivarNames.ts';

// JSON returned by the API. Only identity fields are guaranteed for free catalog reads.
export interface Photo {
  canDelete?: boolean;
  id: number;
  imageUrl: string;
  thumbnailUrl: string | null;
  source: string;
  photographerName: string | null;
  caption?: string | null;
}

export interface Tag {
  id: number;
  category: string;
  name: string;
  displayName: string;
  color: string | null;
  sortOrder: number;
}

export interface PlantDisplay extends NamedPlant {
  regNum?: string | null;
  hybridizer?: string | null;
  habit?: string | null;
  primaryPhoto?: Photo | null;
}

export interface CatalogPlant extends PlantDisplay {
  id: number;
  regNum: string | null;
  regDate?: string | null;
  blossom?: string | null;
  foliage?: string | null;
  altReg?: string | null;
  vintage?: string | null;
  engTrans?: string | null;
  alias?: string | null;
  lineage?: string | null;
}

export interface PlantDetail extends CatalogPlant {
  photos?: Photo[];
  collectionCount?: number;
  wishlistCount?: number;
  extinctionStatus?: string | null;
  plantTags?: { id: number; source: string; tag: Tag }[];
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface UserPlantFields {
  customName: string | null;
  customHybridizer: string | null;
  customBlossom: string | null;
  customFoliage: string | null;
  customHabit: string | null;
  customNotes: string | null;
  dateAcquired: string | null;
  sourceNotes: string | null;
}

export interface UserPlant extends UserPlantFields {
  id: number;
  catalogPlantId: number | null;
  catalogPlant: CatalogPlant | null;
}

export interface ListEntry {
  dateAdded?: string;
  id: number;
  userPlantId: number;
  userPlant: UserPlant;
}

export interface ListFields {
  name: string;
  description: string | null;
  color: string | null;
  isPublic: boolean;
}

export interface PlantList extends ListFields {
  updatedAt?: string;
  isDefault: boolean;
  id: number;
  listPlants: ListEntry[];
}

export interface ProfileFields {
  displayName: string | null;
  username: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  socialInstagram: string | null;
  socialTwitter: string | null;
  socialFacebook: string | null;
  localClub: string | null;
  otherAffiliation: string | null;
  isAvsaMember: boolean;
  profileIsPublic: boolean;
  showEmail: boolean;
}

export interface Profile extends ProfileFields {
  firstClassClaimed: boolean;
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  createdAt: string;
}

export interface PublicProfile extends Omit<
  Profile,
  'isAvsaMember' | 'firstClassClaimed' | 'email' | 'name' | 'profileIsPublic' | 'showEmail'
> {
  email?: string;
  selfReportedAvsaMember: boolean;
  isOwnProfile: boolean;
  stats: { totalPlants: number; publicLists: number; photosContributed: number; reviewsWritten: number };
  lists: (Omit<ListFields, 'isPublic'> & { id: number; plantCount: number })[];
}

export interface AdminStats {
  colorStats: {
    name: string;
    displayName: string;
    color: string | null;
    count: number;
    catalogCount: number;
    collectionPct: number;
    catalogPct: number;
    collectionIndex: number;
  }[];
  totalUsers: number;
  totalCollectedPlants: number;
  totalCatalogPlants: number;
  sticktiteYearStats: { year: number; count: number }[];
  computedAt: string;
  cached?: boolean;
  cachedAt?: string;
}

export interface ReviewItem {
  plantId: number;
  listing: string;
  regNum: string | null;
  hybridizer: string | null;
  kind: 'cyrillic' | 'english';
  source: string;
  options: string[];
  context?: NameForm;
  revision: number;
  approved: string | null;
  history: { value: string; reviewedAt: string; revision: number; reviewer: string }[];
}

export interface ReviewResult {
  items: ReviewItem[];
  names: CultivarNames;
}

export interface PhotoInventory {
  unavailable?: { id: number; uploadedAt: string }[];
  usage: {
    bytes: number;
    maxBytes: number;
    photos: number;
    maxPhotos: number;
    warning: boolean;
    full: boolean;
    unmeasured: number;
  };
  photos: {
    id: number;
    imageUrl: string;
    thumbnailUrl: string | null;
    caption: string | null;
    plant: { name: string };
    pending: boolean;
  }[];
}
