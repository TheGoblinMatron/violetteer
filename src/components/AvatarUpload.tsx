import { photoLimits, uploadSizeMB } from '../../shared/limits.ts';
import { FileInput } from '../design-system/FileInput.tsx';
import { useAuth } from '../context/useAuth.ts';
import { useState, useRef } from 'react';
import { Avatar, IconButton, ConfirmDialog, Menu, MenuItem } from '../design-system/index.ts';
import { Camera, EllipsisVertical, Trash2 } from '../design-system/icons.ts';

const avatarUrl = '/api/users/me/avatar';

export default function AvatarUpload({
  currentImage,
  displayName,
  onUploadSuccess,
}: {
  currentImage?: string | null;
  displayName?: string | null;
  onUploadSuccess: (image: string | null) => void;
}) {
  const { catalogFetch } = useAuth();
  const [removing, setRemoving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Handle file selection
  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG or WebP image');
      return;
    }

    if (file.size > photoLimits.uploadBytes) {
      setError(`Image must be ${uploadSizeMB} MB or less`);
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('avatar', file);

      const response = await catalogFetch(avatarUrl, {
        method: 'POST',
        body: formData,
      });

      const data: { image: string; error?: string } = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Upload failed');
      }

      onUploadSuccess(data.image);
    } catch (err) {
      console.error('Upload error:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      // Reset file input
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDelete = async () => {
    const response = await catalogFetch(avatarUrl, { method: 'DELETE' });
    if (!response.ok) return false;
    setError(null);
    onUploadSuccess(null);
    return true;
  };

  // Trigger file input click
  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  return (
    <div className="row center-items gap-16">
      {/* Avatar with upload overlay */}
      <div className="avatar-upload">
        <IconButton aria-label="Upload profile photo" onClick={handleUploadClick} disabled={uploading}>
          <Avatar size="medium" src={currentImage} name={displayName} loading={uploading} />
        </IconButton>
        {/* Upload/Menu button */}
        <Menu
          trigger={
            <IconButton
              size="small"
              aria-label="Profile photo options"
              disabled={uploading}
              className="avatar-actions"
            >
              {currentImage ? <EllipsisVertical size={18} /> : <Camera size={18} />}
            </IconButton>
          }
        >
          <MenuItem onClick={handleUploadClick}>
            <Camera size={18} className="mr-8" />
            {currentImage ? 'Change photo' : 'Upload photo'}
          </MenuItem>
          {currentImage && (
            <MenuItem onClick={() => setRemoving(true)} style={{ color: 'var(--error)' }}>
              <Trash2 size={18} className="mr-8" />
              Remove photo
            </MenuItem>
          )}
        </Menu>
      </div>

      {removing && (
        <ConfirmDialog
          title="Remove your profile photo?"
          confirmLabel="Remove photo"
          destructive
          errorMessage="Could not remove your profile photo. Try again."
          onClose={() => setRemoving(false)}
          onConfirm={handleDelete}
        >
          Your initials will appear in place of your photo.
        </ConfirmDialog>
      )}

      {/* Hidden file input */}
      <FileInput ref={fileInputRef} onChange={handleFileSelect} accept="image/jpeg,image/png,image/webp" />

      {/* Info text */}
      <div>
        <p className="detail muted">Profile picture</p>
        {error ? (
          <span className="caption danger-text">{error}</span>
        ) : (
          <span className="caption muted">
            Click to {currentImage ? 'change' : 'upload'}. Max {uploadSizeMB}MB.
          </span>
        )}
      </div>
    </div>
  );
}
