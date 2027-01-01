import type { CatalogPlant } from '../../shared/api.ts';
import { useState } from 'react';
import { Button, IconButton, Snackbar, Tooltip } from '@mui/material';
import { LocalOfferOutlined, ContentCopyRounded, OpenInNewRounded } from '@mui/icons-material';
import { nameLabel, namesFor } from '../../shared/cultivarNames.ts';
import PrintLabelsDialog from './PrintLabelsDialog.tsx';
import './CultivarNames.css';

export default function CultivarNames({ plant }: { plant: CatalogPlant }) {
  const { listing, additional } = namesFor(plant);
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState('');

  const copyButton = (label: string, text: string) => (
    <Tooltip title={`Copy ${label}`}>
      <IconButton
        aria-label={`Copy ${label}`}
        size="small"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setMessage('Name copied');
          } catch {
            setMessage('Select the name and copy it manually.');
          }
        }}
      >
        <ContentCopyRounded sx={{ fontSize: 17 }} />
      </IconButton>
    </Tooltip>
  );

  return (
    <section className="cultivar-names" aria-label="Cultivar names">
      <div className="listing-info">
        <span>Catalog listing</span>
        {plant.regNum && <span>AVSA #{plant.regNum}</span>}
      </div>
      <div className="listing-title">
        <h1>{listing}</h1>
        {copyButton('catalog name', listing)}
      </div>
      {additional.length > 0 && (
        <div className="grower-names">
          <div className="listing-info" style={{ flexWrap: 'wrap' }}>
            <h2>Names for growers</h2>
            <Button
              startIcon={<LocalOfferOutlined />}
              size="small"
              onClick={() => setPreview(true)}
              sx={{ textTransform: 'none', color: 'var(--accent)' }}
            >
              Preview label
            </Button>
          </div>
          <dl>
            {additional.map((form) => (
              <div key={form.kind}>
                <dt>
                  {nameLabel(form)}
                  {form.reviewed && <span>Reviewed for growers</span>}
                  {form.source && (
                    <a href={form.source} target="_blank" rel="noreferrer">
                      Grower source <OpenInNewRounded sx={{ fontSize: 12 }} />
                    </a>
                  )}
                </dt>
                <dd>
                  <span>{form.text}</span>
                  {copyButton(nameLabel(form), form.text)}
                </dd>
                {form.variant && (
                  <>
                    <dt>Other suggested spelling</dt>
                    <dd>
                      <span>{form.variant}</span>
                      {copyButton('other suggested spelling', form.variant)}
                    </dd>
                  </>
                )}
              </div>
            ))}
          </dl>
          {additional.some((form) => form.suggested) && (
            <small>Suggested names are unverified. Check the spelling before printing.</small>
          )}
        </div>
      )}
      {preview && <PrintLabelsDialog open previewOnly plants={[plant]} onClose={() => setPreview(false)} />}
      <Snackbar open={!!message} message={message} autoHideDuration={2000} onClose={() => setMessage('')} />
    </section>
  );
}
