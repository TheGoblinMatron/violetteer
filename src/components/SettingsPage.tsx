import { profileLink } from '../../shared/profileLink.ts';
import { usernameError } from '../../shared/username.ts';
import PhotoStorage from './PhotoStorage.tsx';
import { useNotification } from '../design-system/useNotification.tsx';
import StickyFormActions from './StickyFormActions.tsx';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges.ts';
import { OfflineSettings } from './OfflineAccess.tsx';
/**
 * SettingsPage - User profile settings
 *
 * Allows authenticated users to edit their profile information,
 * social links, and privacy settings.
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { TextField, Button, SwitchField, Alert, CircularProgress } from '../design-system/index.ts';
import { AtSign, Camera, Check, Globe, MapPin, User, Users, X } from '../design-system/icons.ts';
import { useAuth } from '../context/useAuth.ts';
import type { useProfile } from '../hooks/useProfile.ts';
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
      error: false,
      helperText: invalid
        ? 'Hidden from your profile. Replace with an HTTPS address or clear this field.'
        : undefined,
    };
  }
  return { error: invalid, helperText: invalid ? message : undefined };
}

export default function SettingsPage({ account }: { account: ReturnType<typeof useProfile> }) {
  const navigate = useNavigate();
  const { readOnly } = useAuth();
  const { profile, loading, error, saving, updateProfile, checkUsername, updateImage, refetch } = account;

  // A grant changes the session scope and remounts Settings. Keep the two
  // submissions separate so that refresh cannot discard a profile draft.
  const [claiming, setClaiming] = useState(false);
  const initial = profileFields(profile);
  // A stale tab must never resubmit untouched privacy settings.
  const [draft, setDraft] = useState<Partial<typeof initial>>({});
  const formData = { ...initial, ...draft };
  const dirty = !!profile && Object.keys(draft).length > 0;
  const { blocker } = useUnsavedChanges(dirty);

  const notify = useNotification();
  const [checked, setChecked] = useState<{ username: string; available: boolean | null }>();
  const username = formData.username !== initial.username ? formData.username : '';
  const availability = username && checked?.username === username ? checked.available : undefined;
  const website = linkEdit(initial.website, formData.website, 'Enter an HTTPS website address.');
  const facebook = linkEdit(
    initial.socialFacebook,
    formData.socialFacebook,
    'Enter an HTTPS Facebook address.',
  );
  const formatError = username ? usernameError(username) : undefined;
  const invalidUsername = !!formatError || availability === false;
  const saveDisabled = readOnly || invalidUsername || website.error || facebook.error;

  useEffect(() => {
    if (!username || formatError) return;
    let current = true;
    const timer = setTimeout(async () => {
      const available = await checkUsername(username);
      if (current) setChecked({ username, available });
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [username, formatError, checkUsername]);

  // Handle input changes
  const handleChange =
    (field: keyof typeof formData) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value =
        event.target.type === 'checkbox' && 'checked' in event.target
          ? event.target.checked
          : event.target.value;
      const next = field === 'username' ? event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') : value;
      setDraft((current) => {
        const changes = { ...current, [field]: next };
        if (next === initial[field]) delete changes[field];
        return changes;
      });
    };

  // Handle form submission
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!dirty || saving || claiming || saveDisabled) return;
    const result = await updateProfile(draft);
    if (result) {
      setDraft({});
      notify('Profile saved.');
    }
  };

  if (readOnly && !profile) {
    return (
      <div className="py-32">
        <OfflineSettings />
        <Alert severity="info">Reconnect to edit your profile.</Alert>
      </div>
    );
  }
  if (loading && !profile) {
    return (
      <div className="py-32 center-text">
        <CircularProgress />
      </div>
    );
  }

  const profileForm = profile && (
    <form noValidate onSubmit={handleSubmit}>
      <fieldset disabled={saving || claiming || readOnly}>
        {/* Profile Section */}
        <div className="panel mb-24">
          <div className="row spread center-items wrap mb-8">
            <h2 className="panel-title">Profile</h2>
            {profile.username && (
              <Button type="button" onClick={() => navigate(`/user/${profile.username}`)}>
                View Profile
              </Button>
            )}
          </div>

          {/* Avatar Upload */}
          <div className="mb-24">
            <AvatarUpload
              currentImage={profile?.image}
              displayName={formData.displayName || profile?.name}
              onUploadSuccess={updateImage}
            />
          </div>

          <TextField
            fullWidth
            label="Display Name"
            value={formData.displayName}
            onChange={handleChange('displayName')}
            placeholder={profile?.name || 'Your display name'}
            margin="normal"
            prefix={<User size={18} />}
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
                ? (formatError ?? 'Choose an available username.')
                : availability === null
                  ? 'Couldn’t check availability. We’ll check when you save.'
                  : formData.username
                    ? `Your profile URL: /user/${formData.username}`
                    : 'Choose a unique username for your profile URL'
            }
            prefix="@"
            suffix={
              username &&
              !formatError &&
              availability !== null &&
              (availability === undefined ? (
                <CircularProgress size={20} />
              ) : availability ? (
                <Check color="var(--success)" aria-label="Username available" />
              ) : (
                <X color="var(--error)" aria-label="Username unavailable" />
              ))
            }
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
            prefix={<MapPin size={18} />}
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
            prefix={<Globe size={18} />}
          />
        </div>

        {/* Social Links Section */}
        <div className="panel mb-24">
          <h2 className="panel-title gutter">Social Links</h2>

          <TextField
            fullWidth
            label="Instagram"
            value={formData.socialInstagram}
            onChange={handleChange('socialInstagram')}
            placeholder="username"
            margin="normal"
            prefix={<Camera size={18} />}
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
            prefix={<Globe size={18} />}
          />

          <TextField
            fullWidth
            label="Twitter / X"
            value={formData.socialTwitter}
            onChange={handleChange('socialTwitter')}
            placeholder="username"
            margin="normal"
            prefix={<AtSign size={18} />}
          />
        </div>

        {/* Memberships Section */}
        <div className="panel mb-24">
          <h2 className="panel-title gutter">Memberships & Affiliations</h2>

          <SwitchField
            checked={formData.isAvsaMember}
            onChange={handleChange('isAvsaMember')}
            label="I am an AVSA member"
            description="Membership is self-reported. This does not verify membership or grant access."
          />

          <TextField
            fullWidth
            label="Local Club"
            value={formData.localClub}
            onChange={handleChange('localClub')}
            placeholder="e.g., Bay Area African Violet Society"
            margin="normal"
            prefix={<Users size={18} />}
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
        </div>

        {/* Privacy Section */}
        <div className="panel mb-24">
          <h2 className="panel-title gutter">Privacy</h2>

          <SwitchField
            checked={formData.profileIsPublic}
            onChange={handleChange('profileIsPublic')}
            label="Make my profile public"
            description={`When enabled, others can view your profile at /user/${formData.username || 'username'}`}
          />

          <SwitchField
            checked={formData.showEmail}
            onChange={handleChange('showEmail')}
            label="Show email on public profile"
            className="mt-16"
            description="Display your email address on your public profile page"
          />
        </div>
      </fieldset>
      <StickyFormActions
        dirty={dirty}
        saving={saving}
        disabled={saveDisabled}
        error={dirty ? (error ?? undefined) : undefined}
        onCancel={() => navigate('/')}
        blocker={blocker}
      />
    </form>
  );

  return (
    <div className="py-32">
      <h1 className="page-title gutter">Settings</h1>

      <OfflineSettings />
      {!readOnly && <PhotoStorage />}
      {!readOnly && <PasskeySettings />}
      {!profile && error && (
        <Alert severity="error" className="mb-16" action={<Button onClick={refetch}>Retry profile</Button>}>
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
    </div>
  );
}
