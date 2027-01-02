import { profileLink } from '../../shared/profileLink.ts';
import PhotoStorage from './PhotoStorage.tsx';
import { useNotification } from '../design-system/useNotification.tsx';
import StickyFormActions from './StickyFormActions.tsx';
import { fieldsChanged, useUnsavedChanges } from '../hooks/useUnsavedChanges.ts';
import { OfflineSettings } from './OfflineAccess.tsx';
/**
 * SettingsPage - User profile settings
 *
 * Allows authenticated users to edit their profile information,
 * social links, and privacy settings.
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Paper,
  Typography,
  TextField,
  Button,
  Box,
  Switch,
  FormControlLabel,
  Alert,
  CircularProgress,
  InputAdornment,
} from '../design-system/index.ts';
import {
  Person,
  Instagram,
  Facebook,
  Twitter,
  Language,
  LocationOn,
  Check,
  Close,
  Groups,
} from '../design-system/icons.ts';
import { useAuth } from '../context/useAuth.ts';
import { useProfile } from '../hooks/useProfile.ts';
import AvatarUpload from './AvatarUpload.tsx';
import PasskeySettings from './PasskeySettings.tsx';
import FirstClassAccess from './FirstClassAccess.tsx';

function profileFields(profile: ReturnType<typeof useProfile>['profile']) {
  return {
    displayName: profile?.displayName || '',
    username: profile?.username || '',
    bio: profile?.bio || '',
    location: profile?.location || '',
    website: profile?.website || '',
    socialInstagram: profile?.socialInstagram || '',
    socialFacebook: profile?.socialFacebook || '',
    socialTwitter: profile?.socialTwitter || '',
    profileIsPublic: profile?.profileIsPublic ?? true,
    showEmail: profile?.showEmail ?? false,
    isAvsaMember: profile?.isAvsaMember ?? false,
    localClub: profile?.localClub || '',
    otherAffiliation: profile?.otherAffiliation || '',
  };
}

// Omit unchanged links so a hidden legacy address never blocks a privacy edit.
function linkEdit(initial: string, value: string, message: string) {
  const invalid = Boolean(value && !profileLink(value));
  if (value === initial) {
    return {
      update: undefined,
      error: false,
      helperText: invalid
        ? 'Hidden from your profile. Replace with an HTTPS address or clear this field.'
        : undefined,
    };
  }
  return { update: value, error: invalid, helperText: invalid ? message : undefined };
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { readOnly } = useAuth();
  const { profile, loading, error, saving, updateProfile, checkUsername, refetch } = useProfile();

  // A grant changes the session scope and remounts Settings. Keep the two
  // submissions separate so that refresh cannot discard a profile draft.
  const [claiming, setClaiming] = useState(false);
  const initial = profileFields(profile);
  const [draft, setDraft] = useState<typeof initial | null>(null);
  const formData = draft ?? initial;
  const dirty = !!profile && fieldsChanged(initial, formData);
  const { blocker } = useUnsavedChanges(dirty);

  const notify = useNotification();
  const [checked, setChecked] = useState<{ username: string; available: boolean }>();
  const username = formData.username !== initial.username ? formData.username : '';
  const availability = username && checked?.username === username ? checked.available : undefined;
  const website = linkEdit(initial.website, formData.website, 'Enter an HTTPS website address.');
  const facebook = linkEdit(
    initial.socialFacebook,
    formData.socialFacebook,
    'Enter an HTTPS Facebook address.',
  );
  const invalidUsername = availability === false;
  const saveDisabled = readOnly || invalidUsername || website.error || facebook.error;

  useEffect(() => {
    if (!username) return;
    let current = true;
    const timer = setTimeout(async () => {
      const { available } = await checkUsername(username);
      if (current) setChecked({ username, available });
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [username, checkUsername]);

  // Handle input changes
  const handleChange =
    (field: keyof typeof formData) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value =
        event.target.type === 'checkbox' && 'checked' in event.target
          ? event.target.checked
          : event.target.value;
      setDraft({
        ...formData,
        [field]: field === 'username' ? event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') : value,
      });
    };

  // Handle form submission
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!dirty || saving || claiming || saveDisabled) return;
    const result = await updateProfile({
      ...formData,
      website: website.update,
      socialFacebook: facebook.update,
    });
    if (result) {
      setDraft(null);
      notify('Profile saved.');
    }
  };

  if (readOnly && !profile) {
    return (
      <Box sx={{ py: 4 }}>
        <OfflineSettings />
        {!readOnly && <PhotoStorage />}
        <Alert severity="info">Reconnect to edit your profile.</Alert>
      </Box>
    );
  }
  if (loading && !profile) {
    return (
      <Box sx={{ py: 4, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  const profileForm = profile && (
    <form noValidate onSubmit={handleSubmit}>
      <Box
        component="fieldset"
        disabled={saving || claiming || readOnly}
        sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}
      >
        {/* Profile Section */}
        <Paper sx={{ p: 3, mb: 3 }}>
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              mb: 1,
            }}
          >
            <Typography variant="h6">Profile</Typography>
            {profile.username && (
              <Button type="button" onClick={() => navigate(`/user/${profile.username}`)}>
                View Profile
              </Button>
            )}
          </Box>

          {/* Avatar Upload */}
          <Box sx={{ mb: 3 }}>
            <AvatarUpload
              currentImage={profile?.image}
              displayName={formData.displayName || profile?.name}
              onUploadSuccess={() => {
                // Refetch profile to get updated image
                refetch();
              }}
            />
          </Box>

          <TextField
            fullWidth
            label="Display Name"
            value={formData.displayName}
            onChange={handleChange('displayName')}
            placeholder={profile?.name || 'Your display name'}
            margin="normal"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Person fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            fullWidth
            label="Username"
            error={invalidUsername}
            value={formData.username}
            onChange={handleChange('username')}
            placeholder="your_username"
            margin="normal"
            helperText={
              invalidUsername
                ? 'Choose an available username.'
                : formData.username
                  ? `Your profile URL: /user/${formData.username}`
                  : 'Choose a unique username for your profile URL'
            }
            slotProps={{
              input: {
                startAdornment: <InputAdornment position="start">@</InputAdornment>,
                endAdornment: username && (
                  <InputAdornment position="end">
                    {availability === undefined ? (
                      <CircularProgress size={20} />
                    ) : availability ? (
                      <Check color="success" />
                    ) : (
                      <Close color="error" />
                    )}
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            fullWidth
            label="Bio"
            value={formData.bio}
            onChange={handleChange('bio')}
            placeholder="Tell us about yourself and your violet collection..."
            margin="normal"
            multiline
            rows={3}
          />

          <TextField
            fullWidth
            label="Location"
            value={formData.location}
            onChange={handleChange('location')}
            placeholder="City, State"
            margin="normal"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <LocationOn fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            fullWidth
            label="Website"
            value={formData.website}
            onChange={handleChange('website')}
            placeholder="https://yourwebsite.com"
            margin="normal"
            type="url"
            error={website.error}
            helperText={website.helperText}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Language fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Paper>

        {/* Social Links Section */}
        <Paper sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" gutterBottom>
            Social Links
          </Typography>

          <TextField
            fullWidth
            label="Instagram"
            value={formData.socialInstagram}
            onChange={handleChange('socialInstagram')}
            placeholder="username"
            margin="normal"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Instagram fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            fullWidth
            label="Facebook"
            type="url"
            error={facebook.error}
            helperText={facebook.helperText}
            value={formData.socialFacebook}
            onChange={handleChange('socialFacebook')}
            placeholder="https://facebook.com/yourprofile"
            margin="normal"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Facebook fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            fullWidth
            label="Twitter / X"
            value={formData.socialTwitter}
            onChange={handleChange('socialTwitter')}
            placeholder="username"
            margin="normal"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Twitter fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Paper>

        {/* Memberships Section */}
        <Paper sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" gutterBottom>
            Memberships & Affiliations
          </Typography>

          <FormControlLabel
            control={<Switch checked={formData.isAvsaMember} onChange={handleChange('isAvsaMember')} />}
            label="I am an AVSA member"
          />
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', ml: 6, mt: -1, mb: 2 }}
          >
            Membership is self-reported. This does not verify membership or grant access.
          </Typography>

          <TextField
            fullWidth
            label="Local Club"
            value={formData.localClub}
            onChange={handleChange('localClub')}
            placeholder="e.g., Bay Area African Violet Society"
            margin="normal"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Groups fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            fullWidth
            label="Other Affiliations"
            value={formData.otherAffiliation}
            onChange={handleChange('otherAffiliation')}
            placeholder="Other plant societies or groups you belong to"
            margin="normal"
            multiline
            rows={2}
          />
        </Paper>

        {/* Privacy Section */}
        <Paper sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" gutterBottom>
            Privacy
          </Typography>

          <FormControlLabel
            control={<Switch checked={formData.profileIsPublic} onChange={handleChange('profileIsPublic')} />}
            label="Make my profile public"
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6, mt: -1 }}>
            When enabled, others can view your profile at /user/{formData.username || 'username'}
          </Typography>

          <FormControlLabel
            control={<Switch checked={formData.showEmail} onChange={handleChange('showEmail')} />}
            label="Show email on public profile"
            sx={{ mt: 2 }}
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6, mt: -1 }}>
            Display your email address on your public profile page
          </Typography>
        </Paper>
      </Box>
      <StickyFormActions
        dirty={dirty}
        saving={saving}
        disabled={saveDisabled}
        error={error ?? undefined}
        onCancel={() => navigate('/')}
        blocker={blocker}
      />
    </form>
  );

  return (
    <Box sx={{ py: 4 }}>
      <Typography variant="h4" gutterBottom>
        Settings
      </Typography>

      <OfflineSettings />
      {!readOnly && <PhotoStorage />}
      {!readOnly && <PasskeySettings />}
      {!profile && error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {!readOnly && (
        <FirstClassAccess
          claimed={profile?.firstClassClaimed === true}
          profileBusy={dirty || saving}
          pending={claiming}
          setPending={setClaiming}
        />
      )}
      {profileForm}
    </Box>
  );
}
