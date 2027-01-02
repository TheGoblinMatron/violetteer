import type { PlantDisplay } from '../../shared/api.ts';
import type { DialogProps } from './props.ts';
import type { LabelOptions } from '../../shared/cultivarNames.ts';
/**
 * PrintLabelsDialog.tsx - Generate printable plant pot labels
 *
 * Features:
 * - Avery-compatible label sizes (94208 small, 94200 large)
 * - Option to include QR codes linking to plant detail pages
 * - Optional grower names appear below the listing in both preview and print
 * - Print-optimized CSS styling
 */
import { useState, useRef, useEffect } from 'react';
import { namesFor, nameLabel, labelOption, labelLines, labelCsv } from '../../shared/cultivarNames.ts';
import QRCode from 'qrcode';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  FormControl,
  FormControlLabel,
  RadioGroup,
  Radio,
  Checkbox,
  Divider,
} from '../design-system/index.ts';
import { Print, Close, Download } from '../design-system/icons.ts';

// Label size configurations - Avery compatible
const LABEL_SIZES = {
  small: {
    name: 'Small - Avery 94208 (2/3" × 1-3/4")',
    width: '1.75in',
    height: '0.667in',
    fontSize: '8px',
    padding: '2px 4px',
    supportsQR: false,
    columns: 4, // 4 columns per row on Avery sheet
  },
  large: {
    name: 'Large - Avery 94200 (1" × 2-5/8")',
    width: '2.625in',
    height: '1in',
    fontSize: '10px',
    padding: '4px 6px',
    supportsQR: true,
    qrSize: 60, // pixels
    columns: 3, // 3 columns per row on Avery sheet
  },
};

// Base URL for QR codes
const PLANT_URL_BASE = 'https://violetteer.com/plant';

export default function PrintLabelsDialog({
  open,
  onClose,
  plants,
  previewOnly = false,
}: DialogProps & { plants: PlantDisplay[]; previewOnly?: boolean }) {
  const [labelSize, setLabelSize] = useState<keyof typeof LABEL_SIZES>('large');
  const [includeDescription, setIncludeDescription] = useState(false);
  const [selected, setSelected] = useState<LabelOptions>({
    alias: true,
    cyrillic: true,
    english: true,
  });
  const forms = plants.flatMap((plant) => namesFor(plant).additional);
  const available = new Map(forms.map((form) => [labelOption(form), nameLabel(form)]));
  const hasSuggestions = forms.some((form) => form.suggested);
  const [includeQrCode, setIncludeQrCode] = useState(false);
  const [qrCodes, setQrCodes] = useState<Record<number, string>>({}); // Map of plant.id -> data URL
  const printRef = useRef<HTMLDivElement>(null);

  // Generate QR codes when dialog opens or plants change
  useEffect(() => {
    if (!open || !includeQrCode) return;

    const generateQRCodes = async () => {
      const codes: Record<number, string> = {};
      for (const plant of plants) {
        if (!plant.id) continue;
        try {
          const url = `${PLANT_URL_BASE}/${plant.id}`;
          codes[plant.id] = await QRCode.toDataURL(url, {
            width: LABEL_SIZES.large.qrSize,
            margin: 1,
          });
        } catch (err) {
          console.error(`Failed to generate QR for plant ${plant.id}:`, err);
        }
      }
      setQrCodes(codes);
    };

    generateQRCodes();
  }, [open, plants, includeQrCode]);

  // Auto-select large size when QR code is enabled
  const handleQrCodeChange = (checked: boolean) => {
    setIncludeQrCode(checked);
    if (checked && labelSize === 'small') {
      setLabelSize('large');
    }
  };

  // Disable QR code when small size is selected
  const handleSizeChange = (size: keyof typeof LABEL_SIZES) => {
    setLabelSize(size);
    if (size === 'small' && includeQrCode) {
      setIncludeQrCode(false);
    }
  };

  const handlePrint = () => {
    const printContent = printRef.current;
    if (!printContent) return;

    const sizeConfig = LABEL_SIZES[labelSize];
    if (
      [...printContent.children].some((label) => {
        const names = label.querySelector<HTMLElement>('[data-names]');
        return !names?.parentElement || names.offsetHeight > names.parentElement.clientHeight;
      })
    ) {
      alert('Some names do not fit. Choose a larger label, remove the QR code or select fewer name lines.');
      return;
    }
    // Create a new window for printing
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups to print labels');
      return;
    }

    // Print the same label nodes as the preview, including the selected name lines.
    const doc = printWindow.document;
    doc.title = `Plant labels (${plants.length})`;
    const style = doc.createElement('style');
    style.textContent = `
      @page { size: letter; margin: 0.5in 0.25in; }
      body { margin: 0; display: grid; justify-content: center;
        grid-template-columns: repeat(${sizeConfig.columns}, ${sizeConfig.width});
        gap: 0.1in; }
    `;
    doc.head.append(style);
    for (const label of printContent.children) {
      doc.body.append(doc.importNode(label, true));
    }
    printWindow.onafterprint = () => printWindow.close();
    Promise.all([...doc.images].map((image) => image.decode())).then(
      () => printWindow.print(),
      () => {
        printWindow.close();
        alert('Could not load QR codes. Please try again.');
      },
    );
  };

  const handleDownloadCSV = () => {
    const csvContent = labelCsv(plants, selected, PLANT_URL_BASE);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `plant-labels-${plants.length}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const sizeConfig = LABEL_SIZES[labelSize];

  return (
    <Dialog open={open} onClose={onClose} maxWidth={previewOnly ? 'sm' : 'md'} fullWidth>
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Print />
          {previewOnly ? 'Preview label' : `Print labels (${plants.length})`}
        </Box>
        <Button aria-label="Close" onClick={onClose} sx={{ minWidth: 0 }}>
          <Close />
        </Button>
      </DialogTitle>

      <DialogContent sx={{ px: { xs: 1.5, sm: 3 } }}>
        <Box
          ref={printRef}
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 1,
            p: 1.5,
            maxHeight: 250,
            overflow: 'auto',
            bgcolor: 'background.placeholder',
            borderRadius: 1,
          }}
        >
          {plants.map((plant, index) => {
            const [listing, ...lines] = labelLines(plant, selected);
            const qr = includeQrCode && plant.id && qrCodes[plant.id];
            return (
              <div
                key={plant.id ?? `custom-${index}`}
                style={{
                  width: sizeConfig.width,
                  height: sizeConfig.height,
                  padding: sizeConfig.padding,
                  boxSizing: 'border-box',
                  background: 'white',
                  color: '#242424',
                  border: '1px solid #555',
                  borderRadius: 4,
                  fontFamily: 'Arial, sans-serif',
                  fontSize: sizeConfig.fontSize,
                  lineHeight: 1.2,
                  display: 'flex',
                  flexShrink: 0,
                  alignItems: 'center',
                  gap: 4,
                  overflow: 'hidden',
                  breakInside: 'avoid',
                }}
              >
                {qr && (
                  <img src={qr} width={LABEL_SIZES.large.qrSize} height={LABEL_SIZES.large.qrSize} alt="QR" />
                )}
                <div style={{ minWidth: 0, overflowWrap: 'anywhere', maxHeight: '100%', overflow: 'hidden' }}>
                  <div data-names>
                    <div style={{ fontWeight: 'bold', fontSize: '1.1em' }}>{listing}</div>
                    {lines.map((line) => (
                      <div key={line} style={{ marginTop: 1 }}>
                        {line}
                      </div>
                    ))}
                  </div>
                  {includeDescription && plant.description && (
                    <div style={{ fontSize: '0.85em', marginTop: 2 }}>{plant.description}</div>
                  )}
                </div>
              </div>
            );
          })}
        </Box>
        <Typography variant="caption" color="text.secondary">
          Check that long names fit before printing.{' '}
          {previewOnly && 'Print or export from one of your lists.'}
        </Typography>
        {available.size > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2">Names on the label</Typography>
            <Typography variant="body2" color="text.secondary">
              The catalog name stays first. Extra lines appear only when available.
            </Typography>
            {[...available].map(([kind, label]) => (
              <FormControlLabel
                key={kind}
                label={label}
                control={
                  <Checkbox
                    size="small"
                    checked={!!selected[kind]}
                    onChange={(e) => setSelected({ ...selected, [kind]: e.target.checked })}
                  />
                }
              />
            ))}
            {selected['suggested-cyrillic'] &&
              plants.map((plant) => {
                const { listing, additional } = namesFor(plant);
                const choice = additional.find((form) => form.kind === 'cyrillic' && form.variant);
                const id = plant.id;
                if (!choice || id == null) return null;
                return (
                  <FormControl key={plant.id} component="fieldset" fullWidth sx={{ mt: 1 }}>
                    <Typography component="legend" variant="body2">
                      {listing}
                    </Typography>
                    <RadioGroup
                      value={selected.variants?.[id] ? 'alternate' : 'original'}
                      onChange={(e) =>
                        setSelected({
                          ...selected,
                          variants: { ...selected.variants, [id]: e.target.value === 'alternate' },
                        })
                      }
                    >
                      <FormControlLabel
                        value="original"
                        control={<Radio size="small" />}
                        label={choice.text}
                      />
                      <FormControlLabel
                        value="alternate"
                        control={<Radio size="small" />}
                        label={choice.variant}
                      />
                    </RadioGroup>
                  </FormControl>
                );
              })}
            {hasSuggestions && (
              <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
                Suggested names are unverified and print with a question mark.
              </Typography>
            )}
          </Box>
        )}
        <Divider sx={{ my: 1.5 }} />
        {/* Options */}
        <Box sx={{ mb: 1.5 }}>
          <Typography variant="subtitle2" gutterBottom>
            Label size
          </Typography>
          <FormControl>
            <RadioGroup
              value={labelSize}
              onChange={(e) => handleSizeChange(e.target.value as keyof typeof LABEL_SIZES)}
            >
              {Object.entries(LABEL_SIZES).map(([key, config]) => (
                <FormControlLabel
                  key={key}
                  value={key}
                  control={<Radio size="small" />}
                  label={config.name}
                />
              ))}
            </RadioGroup>
          </FormControl>
        </Box>

        <Box sx={{ mb: 1.5 }}>
          <Typography variant="subtitle2" gutterBottom>
            Other details
          </Typography>
          <FormControlLabel
            control={
              <Checkbox
                checked={includeQrCode}
                onChange={(e) => handleQrCodeChange(e.target.checked)}
                size="small"
                disabled={labelSize === 'small'}
              />
            }
            label={
              <Box component="span">
                Include QR code
                {labelSize === 'small' && (
                  <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                    — requires Large size
                  </Typography>
                )}
              </Box>
            }
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={includeDescription}
                onChange={(e) => setIncludeDescription(e.target.checked)}
                size="small"
              />
            }
            label="Include description"
          />
        </Box>
      </DialogContent>

      <DialogActions>
        <Button className={previewOnly ? undefined : 'neutral-action'} onClick={onClose}>
          {previewOnly ? 'Done' : 'Cancel'}
        </Button>
        {!previewOnly && (
          <>
            <Button variant="outlined" startIcon={<Download />} onClick={handleDownloadCSV}>
              Download CSV
            </Button>
            <Button
              disabled={includeQrCode && plants.some((plant) => plant.id && !qrCodes[plant.id])}
              variant="contained"
              startIcon={<Print />}
              onClick={handlePrint}
            >
              Print Labels
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
