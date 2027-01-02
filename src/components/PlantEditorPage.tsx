import type { CatalogPlant } from '../../shared/api.ts';
import type { Plants } from './props.ts';
import StickyFormActions from './StickyFormActions.tsx';
import { fieldsChanged, useUnsavedChanges } from '../hooks/useUnsavedChanges.ts';
import CommunityPhotoUpload from './CommunityPhotoUpload.tsx';
import { Navigate, useNavigate, useLocation, useParams } from 'react-router-dom';
import { useEffect, useState, useRef } from 'react';
import {
  Alert,
  Container,
  Paper,
  Button,
  TextField,
  DateField,
  Box,
  MenuItem,
  Typography,
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from '../design-system/index.ts';
import { useAuth } from '../context/useAuth.ts';
import { ExpandMore } from '../design-system/icons.ts';

const habitOptions = [
  'Standard',
  'Semiminiature',
  'Miniature',
  'Large',
  'Small Standard',
  'Trailer',
  'Standard Trailer',
  'Semiminiature Trailer',
  'Miniature Trailer',
  'Saintpaulia species',
];

type Props = { onSave: Plants['savePlant'] };

// Imported text that a native date input would hide must stay visible and editable.
function isLegacyDate(value?: string | null) {
  if (!value) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value;
}

export default function PlantEditorPage({ onSave }: Props) {
  const { id } = useParams();
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to={id ? `/plant/${id}` : '/'} replace />;
  return id ? <ExistingPlant key={id} id={id} onSave={onSave} /> : <Editor plant={null} onSave={onSave} />;
}

function ExistingPlant({ id, onSave }: Props & { id: string }) {
  const { catalogFetch } = useAuth();
  const [plant, setPlant] = useState<CatalogPlant | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (plant) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      // The offline listing can omit editable fields. Only seed a draft from a fresh detail response.
      try {
        const response = await catalogFetch(`/api/plants/${encodeURIComponent(id)}`, { signal }, true);
        if (response.status === 404) {
          if (!signal.aborted) setError('Cultivar not found');
          return;
        }
        if (!response.ok) throw new Error();
        const data: CatalogPlant = await response.json();
        if (data.id !== Number(id)) throw new Error();
        if (!signal.aborted) setPlant(data);
      } catch {
        if (!signal.aborted) setError('Could not load this cultivar.');
      }
    }
    load();
    return () => controller.abort();
  }, [id, catalogFetch, plant]);

  if (error)
    return (
      <Container maxWidth="md">
        <Alert severity="error">{error}</Alert>
        <Button className="neutral-action" onClick={() => navigate('/')}>
          Back to Catalog
        </Button>
      </Container>
    );
  if (!plant) return <div role="status">Loading cultivar…</div>;
  return <Editor plant={plant} onSave={onSave} />;
}

function Editor({ plant, onSave }: Props & { plant: CatalogPlant | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => {
    const fallback = plant ? `/plant/${plant.id}` : '/';
    if (location.state?.from === fallback) navigate(-1);
    else navigate(fallback, { replace: true });
  };
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (plant) heading.current?.focus();
  }, [plant]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const { fullCatalog } = useAuth();
  // Admin authority survives expiry. Never submit blanks for fields that the
  // server omitted from an existing record.
  const identityOnly = !!plant && !fullCatalog;
  const legacyDate = isLegacyDate(plant?.regDate);
  const RegistrationDate = legacyDate ? TextField : DateField;
  const protectedName =
    !!plant && (!!plant.regNum || !!plant.names?.additional.some((form) => form.kind === 'cyrillic'));
  const converted = !!plant?.alias && plant.alias === plant.name;
  const proposedTranslation = /^Possibly:/i.test(plant?.engTrans ?? '');

  const [initial] = useState(() => ({
    name: plant?.name || '',
    regNum: plant?.regNum || '',
    regDate: plant?.regDate || '',
    hybridizer: plant?.hybridizer || '',
    habit: plant?.habit || '',
    blossom: plant?.blossom || '',
    foliage: plant?.foliage || '',
    altReg: plant?.altReg || '',
    vintage: plant?.vintage || '',
    engTrans: plant?.engTrans || '',
    alias: plant?.alias || '',
  }));

  const [formData, setFormData] = useState(initial);
  const editable = (fields: typeof initial) =>
    identityOnly ? { name: fields.name, regNum: fields.regNum } : fields;
  const dirty = fieldsChanged(editable(initial), editable(formData));
  const { blocker, markSaved } = useUnsavedChanges(dirty);
  const [uploading, setUploading] = useState(false);
  const handleChange = (field: keyof typeof formData) => (event: { target: { value: string } }) => {
    setSaveError('');
    setFormData({ ...formData, [field]: event.target.value });
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploading || !formData.name.trim() || !dirty) return;
    const changes = editable(formData);
    setSaving(true);
    setSaveError('');
    try {
      const saved = await onSave(changes, plant?.id);
      // Don't redirect if the user left during the save.
      if (!heading.current) return;
      if ('error' in saved) {
        setSaveError(saved.error);
        setSaving(false);
        return;
      }
      markSaved();
      if (plant) back();
      else navigate(`/plant/${saved.id}`, { replace: true });
    } catch {
      setSaveError('Could not save changes. Please try again.');
      setSaving(false);
    }
  };
  return (
    <Container maxWidth="md" sx={{ pb: 4 }}>
      <Typography component="h1" variant="h4" tabIndex={-1} ref={heading}>
        {plant ? 'Edit Cultivar' : 'Add Cultivar to Catalog'}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2, overflowWrap: 'anywhere' }}>
        {plant ? (plant.names?.listing ?? plant.name) : 'Save the cultivar before adding a photo.'}
      </Typography>
      <Paper component="form" onSubmit={submit} sx={{ pt: { xs: 2, sm: 3 } }}>
        <Box
          component="fieldset"
          disabled={saving}
          sx={{
            border: 0,
            p: 0,
            px: { xs: 2, sm: 3 },
            m: 0,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <TextField
            label="Cultivar Name"
            autoFocus={!plant}
            value={converted ? plant.names?.listing : formData.name}
            disabled={protectedName}
            onChange={handleChange('name')}
            required
            fullWidth
            helperText={
              protectedName
                ? 'Catalog name corrections require registry review.'
                : "e.g., Aca's Lady Jane or Зимова Казка"
            }
          />

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: identityOnly ? '1fr' : '1fr 1fr' },
              gap: 2,
            }}
          >
            <TextField
              label="AVSA Registration Number"
              value={formData.regNum}
              onChange={handleChange('regNum')}
              fullWidth
              helperText="e.g., 5037"
            />

            {!identityOnly && (
              <RegistrationDate
                label="Registration Date"
                value={formData.regDate}
                onChange={handleChange('regDate')}
                fullWidth
                helperText={legacyDate ? 'Existing date as recorded' : 'Type a date or use the calendar.'}
              />
            )}
          </Box>

          {!identityOnly && (
            <>
              <TextField
                label="Hybridizer"
                value={formData.hybridizer}
                onChange={handleChange('hybridizer')}
                fullWidth
                helperText="e.g., J. Brownlie, F. Tinari"
              />

              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' }, gap: 2 }}>
                <TextField
                  select
                  label="Habit"
                  value={formData.habit}
                  onChange={handleChange('habit')}
                  fullWidth
                >
                  <MenuItem value="">
                    <em>Select habit</em>
                  </MenuItem>
                  {habitOptions.map((option) => (
                    <MenuItem key={option} value={option}>
                      {option}
                    </MenuItem>
                  ))}
                </TextField>

                <TextField
                  label="Vintage"
                  value={formData.vintage}
                  onChange={handleChange('vintage')}
                  fullWidth
                  helperText="Year"
                />
              </Box>

              <TextField
                label="Blossom Description"
                value={formData.blossom}
                onChange={handleChange('blossom')}
                multiline
                rows={2}
                fullWidth
                helperText="e.g., Semidouble pink."
              />

              <TextField
                label="Foliage Description"
                value={formData.foliage}
                onChange={handleChange('foliage')}
                multiline
                rows={2}
                fullWidth
                helperText="e.g., Plain, quilted."
              />

              {/* Expandable section for additional fields */}
              <Accordion>
                <AccordionSummary expandIcon={<ExpandMore />}>
                  <Typography>Additional Information (Optional)</Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <TextField
                      label="English Translation"
                      value={formData.engTrans}
                      disabled={proposedTranslation}
                      onChange={handleChange('engTrans')}
                      fullWidth
                      helperText={
                        proposedTranslation
                          ? 'Use Review grower names to correct this proposal.'
                          : "For non-English names, e.g., 'Winter Fairy Tale'"
                      }
                    />

                    <TextField
                      label="Alias / Alternative Name"
                      disabled={converted}
                      value={formData.alias}
                      onChange={handleChange('alias')}
                      fullWidth
                      helperText={
                        converted
                          ? 'The original listing is preserved here from the legacy import.'
                          : 'Other names this cultivar is known by'
                      }
                    />

                    <TextField
                      label="Alternative Registration"
                      value={formData.altReg}
                      onChange={handleChange('altReg')}
                      fullWidth
                      helperText="e.g., CA 288, 1983"
                    />
                  </Box>
                </AccordionDetails>
              </Accordion>
            </>
          )}
          {plant && <CommunityPhotoUpload plantId={plant.id} onUploading={setUploading} />}
        </Box>
        <StickyFormActions
          dirty={dirty}
          saving={saving}
          saveLabel={plant ? 'Save Changes' : 'Add to Catalog'}
          disabled={uploading || !formData.name.trim()}
          error={saveError}
          onCancel={back}
          blocker={blocker}
        />
      </Paper>
    </Container>
  );
}
