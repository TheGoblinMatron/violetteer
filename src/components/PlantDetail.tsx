import { useThumbnail } from '../offline/useThumbnail.ts';
import type { PlantDetail as Detail } from '../../shared/api.ts';
import type { ListActions, Lists, Plants, UserPlants } from './props.ts';
import CultivarNames from './CultivarNames.tsx';
/**
 * PlantDetail.tsx - Ravelry-inspired plant detail page
 *
 * 3-column layout:
 * - Left: Photo gallery
 * - Center: Plant name, hybridizer, specifications table
 * - Right: Community stats (collections, wishlists) + user's lists with notes
 *
 * Responsive: stacks to single column on mobile
 */
import { useState, useEffect, useRef } from 'react';
import {
  Container,
  Typography,
  Button,
  Box,
  Paper,
  IconButton,
  Link,
  Chip,
  TextField,
} from '../design-system/index.ts';
import {
  ArrowBack,
  Edit,
  Delete,
  Add,
  Remove,
  CheckCircle,
  RadioButtonUnchecked,
  LocalFlorist,
  Favorite,
  Collections,
} from '../design-system/icons.ts';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/useAuth.ts';
import { blossomChip } from '../theme.ts';
import DeletePhoto from './DeletePhoto.tsx';
import CommunityPhotoUpload from './CommunityPhotoUpload.tsx';
import ArchivePhotoUpload from './admin/ArchivePhotoUpload.tsx';

export default function PlantDetail({
  lists,
  onAddToList,
  onRemoveFromList,
  onUpdateUserPlant,
  onDeletePlant,
  getListsForPlant,
  getUserPlantForCatalogPlant,
}: ListActions & {
  onUpdateUserPlant: UserPlants['updateUserPlant'];
  onDeletePlant: Plants['deletePlant'];
  getListsForPlant: Lists['getListsForPlant'];
  getUserPlantForCatalogPlant: UserPlants['getUserPlantForCatalogPlant'];
}) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [deletedPhoto, setDeletedPhoto] = useState<number | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<number | null>(null);
  // A plant can appear in several lists. Keep one draft and open it only in the chosen row.
  const [drafts, setDrafts] = useState<Record<number, { entryId: number; text: string } | undefined>>({});
  const [plantDetails, setPlantDetails] = useState<Detail | null>(null);
  const { isAdmin, fullCatalog, catalogFetch, readOnly, usingSnapshot } = useAuth();
  const pendingPhoto = useRef<{ id: number; finish: (ready: boolean) => void } | null>(null);
  useEffect(() => () => pendingPhoto.current?.finish(false), [id]);
  const [revision, setRevision] = useState(0);
  const [failure, setFailure] = useState<{ id: string; status: number } | null>(null);

  // Only use the current detail response. An old autocomplete result must
  // never substitute for an unavailable or newly restricted cultivar.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      let displayed = false;
      const url = `/api/plants/${encodeURIComponent(id)}`;
      // A listing snapshot cannot confirm that a new archive photo is visible.
      const pending = pendingPhoto.current;
      try {
        const response = await catalogFetch(url, { signal }, !!pending);
        if (!response.ok) {
          if (pending && response.status >= 500 && !signal.aborted) return pending.finish(false);
          if (!signal.aborted) setFailure({ id, status: response.status });
          return;
        }
        const data: Detail = await response.json();
        if (signal.aborted) return;
        setFailure(null);
        setPlantDetails(data);
        if (pending) {
          if (!data.photos?.some((photo) => photo.id === pending.id)) pending.finish(false);
          return;
        }
        displayed = true;
        // The snapshot has only the listing photo. Load galleries on demand
        // without blocking the saved detail or storing full-size images.
        if (readOnly || (fullCatalog && !usingSnapshot)) return;
        const extra = await catalogFetch(fullCatalog ? url : url + '/photos', { signal }, true);
        if (extra.ok) {
          const result = await extra.json();
          if (!signal.aborted) setPlantDetails(fullCatalog ? result : { ...data, photos: result });
        } else if (extra.status === 404 && !signal.aborted) {
          setFailure({ id, status: 404 });
        }
      } catch {
        if (pending && !signal.aborted) return pending.finish(false);
        if (!displayed && !signal.aborted) setFailure({ id, status: 500 });
      }
    }
    load();
    return () => controller.abort();
  }, [catalogFetch, fullCatalog, id, revision, readOnly, usingSnapshot]);

  const handleImageUploaded = (photoId: number) => {
    setSelectedPhoto(photoId);
    setRevision((value) => value + 1);
  };
  // Wait for the actual gallery image. A separate preload can cause a second
  // request for private, no-store media and still leave a blank frame.
  const showArchivePhoto = (photoId: number) => {
    if (!fullCatalog) return Promise.resolve(false);
    handleImageUploaded(photoId);
    return new Promise<boolean>((resolve) => {
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        if (pendingPhoto.current?.id === photoId) pendingPhoto.current = null;
        resolve(ready);
      };
      // The write has committed. A stalled image must never block dismissal.
      const timer = setTimeout(() => finish(false), 10000);
      pendingPhoto.current = { id: photoId, finish };
    });
  };
  const plant = plantDetails?.id === Number(id) ? plantDetails : null;
  const cover =
    plant?.photos?.find((photo) => photo.id === selectedPhoto) || plant?.primaryPhoto || plant?.photos?.[0];
  const canDeletePhoto = plant?.photos?.some((photo) => photo.id === cover?.id && photo.canDelete);
  const thumbnail = useThumbnail(cover);
  const coverUrl = cover?.imageUrl || thumbnail;
  const plantListIds = plant ? getListsForPlant(plant.id) : [];

  // Check if plant has additional info (excluding alias/engTrans which are shown elsewhere)
  const hasAdditionalInfo = plant?.lineage || plant?.altReg || plant?.vintage;

  if (failure?.id === id) {
    return (
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Typography variant="h5" color="text.secondary">
          {failure.status === 404 ? 'Cultivar not found' : 'Could not load this cultivar.'}
        </Typography>
        <Button startIcon={<ArrowBack />} onClick={() => navigate('/')} sx={{ mt: 2 }}>
          Back to Catalog
        </Button>
      </Container>
    );
  }

  if (!plant) return <div role="status">Loading cultivar…</div>;

  const closeNotes = (userPlantId: number) => {
    const draft = drafts[userPlantId];
    setDrafts((current) =>
      current[userPlantId] === draft ? { ...current, [userPlantId]: undefined } : current,
    );
  };

  const handleSaveNotes = async (userPlantId: number, text: string) => {
    const saved = await onUpdateUserPlant(userPlantId, { customNotes: text });
    if (saved) closeNotes(userPlantId);
  };

  // Plant CRUD handlers
  const handleDelete = () => {
    if (window.confirm(`Are you sure you want to delete ${plant.name}?`)) {
      onDeletePlant(plant.id);
      navigate('/');
    }
  };

  function removeGalleryPhoto(photoId: number) {
    setPlantDetails(
      (current) =>
        current && {
          ...current,
          primaryPhoto: current.primaryPhoto?.id === photoId ? null : current.primaryPhoto,
          photos: current.photos?.filter((photo) => photo.id !== photoId),
        },
    );
  }

  function photoDeleted(photoId: number) {
    removeGalleryPhoto(photoId);
    setDeletedPhoto(photoId);
    setSelectedPhoto((selected) => (selected === photoId ? null : selected));
  }

  // List toggle handler
  const handleToggleList = async (listId: number) => {
    if (plantListIds.includes(listId)) {
      const userPlant = getUserPlantForCatalogPlant(plant.id);
      if (userPlant) await onRemoveFromList(listId, userPlant.id);
    } else {
      await onAddToList(listId, plant.id);
    }
  };

  return (
    <>
      <Container maxWidth="lg">
        {/* Header with back button and actions */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Button startIcon={<ArrowBack />} onClick={() => navigate('/')} size="small">
            Back to Catalog
          </Button>
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {isAdmin && (
              <IconButton
                size="small"
                disabled={readOnly}
                onClick={() => navigate(`/plant/${plant.id}/edit`, { state: { from: location.pathname } })}
                title="Edit"
              >
                <Edit fontSize="small" />
              </IconButton>
            )}
            {isAdmin && (
              <IconButton
                size="small"
                color="error"
                disabled={readOnly}
                onClick={handleDelete}
                title="Delete plant"
              >
                <Delete fontSize="small" />
              </IconButton>
            )}
          </Box>
        </Box>

        <div className="cultivar-detail">
          <CultivarNames plant={plant} />
          <div className="cultivar-photo">
            {/* Primary photo (or fallback) */}
            {cover && coverUrl ? (
              <Box>
                <Box
                  component="img"
                  src={coverUrl}
                  onLoad={() => {
                    if (pendingPhoto.current?.id === cover.id) pendingPhoto.current.finish(true);
                  }}
                  onError={() => {
                    if (pendingPhoto.current?.id !== cover.id) return;
                    pendingPhoto.current.finish(false);
                    // Keep the other photos usable if the new media cannot be fetched.
                    removeGalleryPhoto(cover.id);
                  }}
                  alt={plant.name}
                  sx={{
                    width: '100%',
                    aspectRatio: '4 / 3',
                    bgcolor: 'background.inset',
                    objectFit: 'contain',
                    borderRadius: 1,
                  }}
                />
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                    flexWrap: 'wrap',
                  }}
                >
                  {cover.source === 'USER' ? (
                    <Typography variant="caption">Community photo</Typography>
                  ) : (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                      {cover.source === 'ARCHIVE' ? 'Archive photo' : 'AVSA photo'}
                      {cover.photographerName && ` by ${cover.photographerName}`}
                    </Typography>
                  )}
                  {canDeletePhoto && (
                    <DeletePhoto key={cover.id} id={cover.id} preview={coverUrl} onDeleted={photoDeleted} />
                  )}
                </Box>
              </Box>
            ) : readOnly ? (
              <Box
                sx={{
                  width: '100%',
                  aspectRatio: '4 / 3',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bgcolor: 'background.placeholder',
                  borderRadius: 1,
                }}
              >
                <LocalFlorist sx={{ fontSize: 80, color: 'placeholderIcon' }} />
              </Box>
            ) : null}

            {plant.photos && plant.photos.length > 1 && (
              <Box sx={{ display: 'flex', gap: 1, mt: 1, overflowX: 'auto', p: 0.5 }}>
                {plant.photos.map((photo, index) => (
                  <Button
                    type="button"
                    key={photo.id}
                    aria-label={`View photo ${index + 1}`}
                    aria-pressed={photo.id === cover?.id}
                    onClick={() => setSelectedPhoto(photo.id)}
                    sx={{
                      minWidth: 60,
                      p: 0,
                      border: '2px solid',
                      borderColor: photo.id === cover?.id ? 'primary.main' : 'transparent',
                    }}
                  >
                    <Box
                      component="img"
                      src={photo.thumbnailUrl || photo.imageUrl}
                      alt=""
                      sx={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 0.5 }}
                    />
                  </Button>
                ))}
              </Box>
            )}
            {!readOnly && (
              <Box sx={{ mt: coverUrl ? 2 : 0 }}>
                {isAdmin ? (
                  <ArchivePhotoUpload
                    key={plant.id}
                    plantId={plant.id}
                    compact={!!coverUrl}
                    deletedPhoto={deletedPhoto}
                    onDeleted={photoDeleted}
                    onUploaded={showArchivePhoto}
                  />
                ) : (
                  <CommunityPhotoUpload
                    key={plant.id}
                    plantId={plant.id}
                    compact={!!coverUrl}
                    deletedPhoto={deletedPhoto}
                    onUploaded={handleImageUploaded}
                  />
                )}
              </Box>
            )}
          </div>
          <div className="cultivar-facts">
            <Paper sx={{ p: 2.5, mb: 3 }}>
              {fullCatalog && <Typography variant="subtitle2">Catalog description</Typography>}
              {plant.description && (
                <Typography variant="body1" sx={{ mt: 2, lineHeight: 1.6, wordWrap: 'break-word' }}>
                  {plant.description}
                </Typography>
              )}
              {!fullCatalog && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Full descriptions and official photos require active catalog access.
                </Typography>
              )}
            </Paper>

            {/* Additional Information (lineage, altReg, vintage only) */}
            {hasAdditionalInfo && (
              <Paper sx={{ p: 3 }}>
                <Typography variant="h6" gutterBottom>
                  Additional Information
                </Typography>
                {plant.lineage && (
                  <Typography variant="body2" sx={{ mb: 0.5 }}>
                    <strong>Lineage:</strong> {plant.lineage}
                  </Typography>
                )}
                {plant.altReg && (
                  <Typography variant="body2" sx={{ mb: 0.5 }}>
                    <strong>Alt. Registration:</strong> {plant.altReg}
                  </Typography>
                )}
                {plant.vintage && (
                  <Typography variant="body2">
                    <strong>Vintage:</strong> {plant.vintage}
                  </Typography>
                )}
              </Paper>
            )}

            {/* Tags Section - grouped by category */}
            {plant.plantTags &&
              plant.plantTags.length > 0 &&
              (() => {
                // Group tags by category
                const tagsByCategory = plant.plantTags.reduce<
                  Record<string, NonNullable<Detail['plantTags']>>
                >((acc, plantTag) => {
                  const category = plantTag.tag.category;
                  if (!acc[category]) acc[category] = [];
                  acc[category].push(plantTag);
                  return acc;
                }, {});

                // Human-readable category labels
                const categoryLabels: Record<string, string> = {
                  color: 'Blossom Color',
                  leaf_color: 'Leaf Color',
                  bloom_type: 'Bloom Type',
                  foliage: 'Foliage',
                  habit: 'Growth Habit',
                  size: 'Size',
                };

                return (
                  <Paper sx={{ p: 3, mt: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Tags
                    </Typography>
                    {Object.entries(tagsByCategory).map(([category, plantTags]) => (
                      <Box key={category} sx={{ mb: 1.5, '&:last-child': { mb: 0 } }}>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: 'block', mb: 0.5 }}
                        >
                          {categoryLabels[category] || category}
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                          {plantTags.map((plantTag) => {
                            const tag = plantTag.tag;
                            return (
                              <Chip
                                key={plantTag.id}
                                label={tag.displayName}
                                size="small"
                                sx={{
                                  ...blossomChip(tag.color),
                                  fontWeight: 500,
                                }}
                              />
                            );
                          })}
                        </Box>
                      </Box>
                    ))}
                  </Paper>
                );
              })()}
          </div>

          {/* Column 3: Community Stats & User Lists */}
          <div className="cultivar-community">
            {/* Community Stats */}
            {fullCatalog && (
              <Paper sx={{ p: 3, mb: 3 }}>
                <Typography variant="h6" gutterBottom>
                  Community
                </Typography>

                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Collections sx={{ color: 'success.main', fontSize: 20 }} />
                  <Typography variant="h6" sx={{ lineHeight: 1 }}>
                    {plant.collectionCount || 0}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {plant.collectionCount === 1 ? 'Collection' : 'Collections'}
                  </Typography>
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
                  <Favorite sx={{ color: 'error.main', fontSize: 20 }} />
                  <Typography variant="h6" sx={{ lineHeight: 1 }}>
                    {plant.wishlistCount ?? '—'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Wishlisted
                  </Typography>
                </Box>

                {plant.extinctionStatus === 'likely_extinct' && (
                  <Chip label="Likely Extinct" color="warning" size="small" sx={{ mt: 1.5 }} />
                )}
              </Paper>
            )}

            {/* User's Lists */}
            <Paper sx={{ p: 3 }}>
              <Typography variant="h6" gutterBottom>
                Your Lists
              </Typography>

              {lists.map((list) => {
                const isInList = plantListIds.includes(list.id);
                const listPlant = list.listPlants?.find((lp) => lp.userPlant?.catalogPlantId === plant.id);

                const draft = listPlant && drafts[listPlant.userPlantId];
                return (
                  <Box key={list.id} sx={{ mt: 1.5 }}>
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        {isInList ? (
                          <CheckCircle sx={{ color: 'success.main', fontSize: 18 }} />
                        ) : (
                          <RadioButtonUnchecked sx={{ color: 'text.secondary', fontSize: 18 }} />
                        )}
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: isInList ? 500 : 400,
                            color: isInList ? 'text.primary' : 'text.secondary',
                          }}
                        >
                          {list.name}
                        </Typography>
                      </Box>
                      <IconButton
                        size="small"
                        disabled={readOnly}
                        aria-label={isInList ? `Remove from ${list.name}` : `Add to ${list.name}`}
                        onClick={() => handleToggleList(list.id)}
                        sx={{ p: 0.5 }}
                      >
                        {isInList ? <Remove fontSize="small" /> : <Add fontSize="small" />}
                      </IconButton>
                    </Box>

                    {/* Inline notes for lists the plant is in */}
                    {isInList && listPlant && listPlant.userPlant && (
                      <Box sx={{ ml: 3.5, mt: 0.5 }}>
                        {draft?.entryId === listPlant.id ? (
                          <Box>
                            <TextField
                              autoFocus
                              slotProps={{ htmlInput: { 'aria-label': `Notes in ${list.name}` } }}
                              fullWidth
                              size="small"
                              multiline
                              rows={2}
                              value={draft.text}
                              onChange={(e) =>
                                setDrafts({
                                  ...drafts,
                                  [listPlant.userPlantId]: { ...draft, text: e.target.value },
                                })
                              }
                              placeholder="Add notes..."
                              sx={{ mb: 0.5 }}
                            />
                            <Box sx={{ display: 'flex', gap: 0.5 }}>
                              <Button
                                size="small"
                                variant="contained"
                                disabled={readOnly}
                                onClick={() => handleSaveNotes(listPlant.userPlantId, draft.text)}
                                sx={{ minWidth: 0, px: 1.5 }}
                              >
                                Save
                              </Button>
                              <Button
                                size="small"
                                disabled={readOnly}
                                onClick={() => closeNotes(listPlant.userPlantId)}
                                sx={{ minWidth: 0, px: 1 }}
                              >
                                Cancel
                              </Button>
                            </Box>
                          </Box>
                        ) : (
                          <Link
                            component="button"
                            type="button"
                            disabled={readOnly}
                            variant="caption"
                            color="text.secondary"
                            underline="hover"
                            sx={{
                              textAlign: 'left',
                              fontStyle: listPlant.userPlant.customNotes ? 'normal' : 'italic',
                            }}
                            onClick={() =>
                              setDrafts({
                                ...drafts,
                                [listPlant.userPlantId]: {
                                  entryId: listPlant.id,
                                  text: draft?.text ?? listPlant.userPlant.customNotes ?? '',
                                },
                              })
                            }
                          >
                            {listPlant.userPlant.customNotes || 'Add notes...'}
                          </Link>
                        )}
                      </Box>
                    )}
                  </Box>
                );
              })}

              <Button
                size="small"
                startIcon={<Add />}
                disabled={readOnly}
                onClick={() =>
                  navigate('/list/new', {
                    state: { fromApp: true, plantId: plant.id, plantName: plant.name },
                  })
                }
                sx={{ mt: 2 }}
              >
                Create New List
              </Button>
            </Paper>
          </div>
        </div>
      </Container>
    </>
  );
}
