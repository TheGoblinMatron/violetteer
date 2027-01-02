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
  Alert,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  FormControlLabel,
  RadioGroup,
  Radio,
  Checkbox,
  Divider,
} from '../design-system/index.ts';
import { Download, Printer, X } from '../design-system/icons.ts';

// Label size configurations - Avery compatible
const LABEL_SIZES = {
  small: {
    name: 'Small - Avery 94208 (2/3" × 1-3/4")',
    width: '1.75in',
    height: '0.667in',
    fontSize: '8px',
    padding: '2px 4px',
    columns: 4, // 4 columns per row on Avery sheet
  },
  large: {
    name: 'Large - Avery 94200 (1" × 2-5/8")',
    width: '2.625in',
    height: '1in',
    fontSize: '10px',
    padding: '4px 6px',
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

  const [printError, setPrintError] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !includeQrCode) return;
    let cancelled = false;
    async function generate() {
      const codes: Record<number, string> = {};
      for (const plant of plants) {
        if (cancelled) return;
        if (!plant.id || codes[plant.id]) continue;
        codes[plant.id] = await QRCode.toDataURL(`${PLANT_URL_BASE}/${plant.id}`, {
          width: LABEL_SIZES.large.qrSize,
          margin: 1,
        });
      }
      if (!cancelled) {
        setQrCodes(codes);
        setQrFailed(false);
      }
    }
    void generate().catch(() => {
      if (!cancelled) setQrFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, plants, includeQrCode, attempt]);

  function close() {
    setPrintError('');
    setQrFailed(false);
    onClose();
  }

  const handlePrint = () => {
    setPrintError('');
    const printContent = printRef.current;
    if (!printContent) return;

    const sizeConfig = LABEL_SIZES[labelSize];
    if (
      [...printContent.children].some((label) => {
        const names = label.querySelector<HTMLElement>('[data-names]');
        return !names?.parentElement || names.offsetHeight > names.parentElement.clientHeight;
      })
    ) {
      setPrintError(
        'Some names do not fit. Choose a larger label, remove the QR code or select fewer name lines.',
      );
      return;
    }
    // Create a new window for printing
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setPrintError('Allow pop-ups for this site, then try printing again.');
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
        setPrintError('Could not load QR codes. Please try again.');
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
    <Dialog open={open} onClose={close} maxWidth={previewOnly ? 'sm' : 'md'}>
      <DialogTitle className="row spread center-items">
        <div className="row center-items gap-8">
          <Printer />
          {previewOnly ? 'Preview label' : `Print labels (${plants.length})`}
        </div>
        <IconButton aria-label="Close" onClick={close}>
          <X />
        </IconButton>
      </DialogTitle>

      <DialogContent onChange={() => setPrintError('')} className="form-inset">
        <div
          ref={printRef}
          className="row wrap gap-8 p-12"
          style={{
            maxHeight: 250,
            overflow: 'auto',
            backgroundColor: 'var(--placeholder)',
            borderRadius: 'var(--radius)',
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
        </div>
        <span className="caption muted">
          Check that long names fit before printing.{' '}
          {previewOnly && 'Print or export from one of your lists.'}
        </span>
        {available.size > 0 && (
          <div className="mt-16">
            <p className="label">Names on the label</p>
            <p className="detail muted">
              The catalog name stays first. Extra lines appear only when available.
            </p>
            {[...available].map(([kind, label]) => (
              <FormControlLabel
                key={kind}
                label={label}
                control={
                  <Checkbox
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
                  <fieldset key={plant.id} className="field-group mt-8">
                    <legend className="detail">{listing}</legend>
                    <RadioGroup
                      value={selected.variants?.[id] ? 'alternate' : 'original'}
                      onChange={(e) =>
                        setSelected({
                          ...selected,
                          variants: { ...selected.variants, [id]: e.target.value === 'alternate' },
                        })
                      }
                    >
                      <Radio
                        value="original"

                        label={choice.text}
                      />
                      <Radio
                        value="alternate"

                        label={choice.variant}
                      />
                    </RadioGroup>
                  </fieldset>
                );
              })}
            {hasSuggestions && (
              <span className="caption muted" style={{ display: 'block' }}>
                Suggested names are unverified and print with a question mark.
              </span>
            )}
          </div>
        )}
        <Divider className="my-12" />
        {/* Options */}
        <div className="mb-12">
          <p className="label gutter">Label size</p>
          <div className="field-group">
            <RadioGroup
              value={labelSize}
              onChange={(e) => {
                const size = e.target.value === 'small' ? 'small' : 'large';
                setLabelSize(size);
                if (size === 'small') setIncludeQrCode(false);
              }}
            >
              {Object.entries(LABEL_SIZES).map(([key, config]) => (
                <Radio
                  key={key}
                  value={key}

                  label={config.name}
                />
              ))}
            </RadioGroup>
          </div>
        </div>

        <div className="mb-12">
          <p className="label gutter">Other details</p>
          <FormControlLabel
            control={
              <Checkbox
                checked={includeQrCode}
                onChange={(e) => {
                  setQrFailed(false);
                  setIncludeQrCode(e.target.checked);
                }}
                disabled={labelSize === 'small'}
              />
            }
            label={
              <span>
                Include QR code
                {labelSize === 'small' && <span className="caption muted ml-8">— requires Large size</span>}
              </span>
            }
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={includeDescription}
                onChange={(e) => setIncludeDescription(e.target.checked)}
              />
            }
            label="Include description"
          />
        </div>
      </DialogContent>

      {includeQrCode && qrFailed && (
        <Alert
          severity="error"
          action={
            <Button
              onClick={() => {
                setQrFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              Retry
            </Button>
          }
        >
          Could not create QR codes. Retry or turn off QR codes.
        </Alert>
      )}
      {printError && <Alert severity="error">{printError}</Alert>}
      <DialogActions>
        <Button className={previewOnly ? undefined : 'neutral-action'} onClick={close}>
          {previewOnly ? 'Done' : 'Cancel'}
        </Button>
        {!previewOnly && (
          <>
            <Button variant="outline" onClick={handleDownloadCSV} icon={<Download />}>
              Download CSV
            </Button>
            <Button
              disabled={includeQrCode && (qrFailed || plants.some((plant) => plant.id && !qrCodes[plant.id]))}
              variant="primary"
              onClick={handlePrint}
              icon={<Printer />}
            >
              Print Labels
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
