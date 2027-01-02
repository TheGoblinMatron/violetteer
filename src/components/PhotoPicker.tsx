import { photoLimits, uploadSizeMB } from '../../shared/limits.ts';
import { useCallback, useId, useRef } from 'react';
import { FileInput } from '../design-system/FileInput.tsx';
import { Box, Button, Typography } from '../design-system/index.ts';
import { PhotoCamera } from '../design-system/icons.ts';

export default function PhotoPicker({
  file,
  label,
  disabled,
  compact,
  autoFocus,
  onChange,
  onError,
}: {
  file: File | null;
  label: string;
  disabled: boolean;
  compact?: boolean;
  autoFocus?: boolean;
  onChange: (file: File | null) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <FileInput
        ref={input}
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = '';
          if (!next) return;
          const valid = next.size && ['image/jpeg', 'image/png', 'image/webp'].includes(next.type);
          if (!valid || next.size >= photoLimits.uploadBytes) {
            onChange(null);
            return onError(
              valid ? `Choose a photo smaller than ${uploadSizeMB} MB.` : 'Choose a JPEG, PNG or WebP image.',
            );
          }
          onError('');
          onChange(next);
        }}
      />
      <PhotoFrame
        file={file}
        label={label}
        disabled={disabled}
        compact={compact}
        autoFocus={autoFocus}
        onClick={() => input.current?.click()}
      />
    </>
  );
}

export function PhotoFrame({
  file,
  label,
  compact,
  disabled,
  autoFocus,
  onClick,
  opensDialog,
}: {
  file: File | null;
  label: string;
  compact?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  onClick: () => void;
  opensDialog?: boolean;
}) {
  const hint = useId();
  const showPreview = useCallback(
    (image: HTMLImageElement | null) => {
      if (!file || !image) return;
      const url = URL.createObjectURL(file);
      image.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file],
  );

  return (
    <Box sx={{ width: '100%', maxWidth: 480 }}>
      <Button
        type="button"
        autoFocus={autoFocus}
        aria-haspopup={opensDialog ? 'dialog' : undefined}
        aria-label={file && !opensDialog ? 'Choose another photo' : label}
        aria-describedby={hint}
        disabled={disabled}
        onClick={onClick}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          width: compact && !file ? 112 : '100%',
          aspectRatio: '4 / 3',
          p: 0,
          overflow: 'hidden',
          borderRadius: 2,
          bgcolor: 'background.inset',
          border: file ? 'none' : '1px dashed',
          borderColor: 'placeholderIcon',
          '&:hover': { bgcolor: 'background.placeholder', borderColor: 'primary.main' },
        }}
      >
        {file ? (
          <Box
            component="img"
            alt="Selected photo"
            ref={showPreview}
            sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
          />
        ) : (
          <>
            <PhotoCamera sx={{ fontSize: compact ? 28 : 44 }} />
            {!compact && label}
          </>
        )}
      </Button>
      <Typography id={hint} variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
        {compact && !file && <>{label} · </>}1024 × 768 px recommended · Under {uploadSizeMB} MB
      </Typography>
    </Box>
  );
}
