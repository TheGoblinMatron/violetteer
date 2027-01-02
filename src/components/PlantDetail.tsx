import { namesFor } from '../../shared/cultivarNames.ts';
import PlantGallery from './PlantGallery.tsx';
import type { PlantDetail as Detail } from '../../shared/api.ts';
import type { Plants } from './props.ts';
import PersonalPlantPanel, { type PersonalPlantProps } from './PersonalPlantPanel.tsx';
import CultivarNames from './CultivarNames.tsx';
/**
 * PlantDetail.tsx - Ravelry-inspired plant detail page
 *
 * 3-column layout:
 * - Left: Photo gallery
 * - Center: Plant name, hybridizer, specifications table
 * - Right: Personal plant controls and community stats
 *
 * Responsive: stacks to single column on mobile
 */
import { useState, useEffect, useRef } from 'react';
import {
  ConfirmDialog,
  Container,
  Typography,
  Button,
  Box,
  Paper,
  IconButton,
  Chip,
} from '../design-system/index.ts';
import { ArrowBack, Edit, Delete, Favorite, Collections } from '../design-system/icons.ts';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/useAuth.ts';
import { blossomChip } from '../theme.ts';
export default function PlantDetail({
  onDeletePlant,
  ...personal
}: PersonalPlantProps & { onDeletePlant: Plants['deletePlant'] }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [plantDetails, setPlantDetails] = useState<Detail | null>(null);
  const { isAdmin, fullCatalog, catalogFetch, readOnly, usingSnapshot } = useAuth();
  const [failure, setFailure] = useState<{ id: string; status: number } | null>(null);

  // Only use the current detail response. An old autocomplete result must
  // never substitute for an unavailable or newly restricted cultivar.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      let displayed = false;
      const url = `/api/plants/${encodeURIComponent(id)}`;
      try {
        const response = await catalogFetch(url, { signal });
        if (!response.ok) {
          if (!signal.aborted) setFailure({ id, status: response.status });
          return;
        }
        const data = await response.json();
        if (signal.aborted) return;
        setFailure(null);
        setPlantDetails(data);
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
        if (!displayed && !signal.aborted) setFailure({ id, status: 500 });
      }
    }
    load();
    return () => controller.abort();
  }, [catalogFetch, fullCatalog, id, readOnly, usingSnapshot]);

  const plant = plantDetails?.id === Number(id) ? plantDetails : null;

  // Check if plant has additional info (excluding alias/engTrans which are shown elsewhere)
  const hasAdditionalInfo = plant?.lineage || plant?.altReg || plant?.vintage;

  if (failure?.id === id) {
    return (
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Typography variant="h5" color="text.secondary">
          {failure.status === 404 ? 'Cultivar not found' : 'Could not load this cultivar.'}
        </Typography>
        <Button
          className="neutral-action"
          startIcon={<ArrowBack />}
          onClick={() => navigate('/')}
          sx={{ mt: 2 }}
        >
          Back to Catalog
        </Button>
      </Container>
    );
  }

  if (!plant) return <div role="status">Loading cultivar…</div>;

  return (
    <>
      {isAdmin && !readOnly && deleteId === plant.id && (
        <ConfirmDialog
          title="Delete catalog plant?"
          confirmLabel="Delete"
          destructive
          errorMessage="Could not delete the catalog plant. Please try again."
          onClose={() => setDeleteId(null)}
          onConfirm={async () => {
            const deleted = await onDeletePlant(plant.id);
            if (deleted && deleteButton.current) navigate('/');
            return deleted;
          }}
        >
          Delete <strong>{namesFor(plant).listing}</strong> from the catalog for everyone? This cannot be
          undone.
        </ConfirmDialog>
      )}
      <Container maxWidth="lg">
        {/* Header with back button and actions */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Button
            className="neutral-action"
            startIcon={<ArrowBack />}
            onClick={() => navigate('/')}
            size="small"
          >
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
                ref={deleteButton}
                onClick={() => setDeleteId(plant.id)}
                title="Delete plant"
              >
                <Delete fontSize="small" />
              </IconButton>
            )}
          </Box>
        </Box>

        <div className="cultivar-detail">
          <CultivarNames plant={plant} />
          <PlantGallery key={plant.id} plant={plant} onChange={setPlantDetails} />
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

          <div className="cultivar-community">
            <PersonalPlantPanel key={plant.id} plant={plant} {...personal} />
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
          </div>
        </div>
      </Container>
    </>
  );
}
