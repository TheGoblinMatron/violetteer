import { profileLink } from '../../shared/profileLink.ts';
import { usernameError } from '../../shared/username.ts';
import { swatchForeground } from '../theme.ts';
import type { PublicProfile } from '../../shared/api.ts';
/**
 * PublicProfilePage - View a user's public profile
 *
 * 3-column layout:
 * - Left: Avatar and contact info
 * - Center: Bio, details, social links, memberships
 * - Right: Stats and public lists
 */

import { useState, useEffect } from 'react';
import { Link, useParams, useNavigate } from 'react-router';
import {
  Alert,
  Avatar,
  Chip,
  Button,
  CircularProgress,
  IconButton,
  Tooltip,
  Divider,
} from '../design-system/index.ts';
import {
  AtSign,
  BadgeCheck,
  CalendarDays,
  Camera,
  Flower2,
  Globe,
  List,
  LockKeyhole,
  Mail,
  MapPin,
  MessageSquareText,
  Pencil,
  Users,
} from '../design-system/icons.ts';

function ListSwatch({ color }: { color?: string | null }) {
  return (
    <div
      style={{
        width: 40,
        height: 40,
        flexShrink: 0,
        borderRadius: 'var(--radius)',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: color || 'var(--placeholder)',
        color: color ? swatchForeground(color) : 'var(--ink)',
      }}
    >
      <Flower2 size={20} />
    </div>
  );
}

export default function PublicProfilePage() {
  const { username = '' } = useParams();
  return <ProfileView key={username} username={username} />;
}

function ProfileView({ username }: { username: string }) {
  const navigate = useNavigate();
  const invalid = !!usernameError(username);
  const [result, setResult] = useState<PublicProfile | 'loading' | 'missing' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/users/' + encodeURIComponent(username), {
          signal: controller.signal,
        });
        if (response.status === 404) return setResult('missing');
        if (!response.ok) throw new Error();
        const profile: PublicProfile = await response.json();
        if (!controller.signal.aborted) setResult(profile);
      } catch {
        if (!controller.signal.aborted) setResult('error');
      }
    }
    void load();
    return () => controller.abort();
  }, [username, attempt, invalid]);

  if (result === 'error') {
    return (
      <Alert
        severity="error"
        action={
          <Button
            onClick={() => {
              setResult('loading');
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        }
      >
        Could not load this profile.
      </Alert>
    );
  }
  if (result === 'missing' || invalid) {
    return (
      <div className="py-32 center-text">
        <LockKeyhole size={64} className="mb-16" style={{ color: 'var(--placeholder-icon)' }} />
        <h1 className="section-title gutter">Profile Not Found</h1>
        <p className="body-copy muted mb-24">This user doesn't exist or their profile is private.</p>
        <Button className="neutral-action" onClick={() => navigate('/')}>
          Back to Catalog
        </Button>
      </div>
    );
  }

  if (result === 'loading') {
    return (
      <div className="py-32 center-text">
        <CircularProgress />
      </div>
    );
  }

  const profile = result;
  const website = profileLink(profile.website);
  const facebook = profileLink(profile.socialFacebook);
  const hasSocial = profile.socialInstagram || facebook || profile.socialTwitter;
  const hasMembership = profile.selfReportedAvsaMember || profile.localClub || profile.otherAffiliation;
  // Format date
  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  };

  return (
    <div className="profile-grid">
      <div className="profile-sidebar">
        <div className="panel center-text">
          <Avatar size="large" name={profile.displayName} src={profile.image} className="mb-16" />
          <div className="row center-items gap-4 mb-4" style={{ justifyContent: 'center' }}>
            <h1 className="section-title">{profile.displayName}</h1>
            {profile.isOwnProfile && (
              <Tooltip title="Edit profile">
                <IconButton size="small" onClick={() => navigate('/settings')}>
                  <Pencil size={18} />
                </IconButton>
              </Tooltip>
            )}
          </div>
          <p className="detail muted mb-16">@{profile.username}</p>

          <Divider className="my-16" />
          <div style={{ textAlign: 'left' }}>
            {profile.location && (
              <div className="row center-items gap-8 mb-12 muted">
                <MapPin size={18} />
                <p className="detail">{profile.location}</p>
              </div>
            )}

            {website && (
              <div className="row center-items gap-8 mb-12 muted">
                <Globe size={18} className="muted" />
                <a href={website.href} target="_blank" rel="noopener noreferrer" className="detail">
                  {website.hostname}
                </a>
              </div>
            )}

            {profile.email && (
              <div className="row center-items gap-8 mb-12 muted">
                <Mail size={18} />
                <p className="detail">{profile.email}</p>
              </div>
            )}

            <div className="row center-items gap-8 muted">
              <CalendarDays size={18} />
              <p className="detail">Joined {formatDate(profile.createdAt)}</p>
            </div>
          </div>
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        {profile.bio && (
          <div className="panel mb-24">
            <h2 className="panel-title gutter">About</h2>
            <p className="body-copy">{profile.bio}</p>
          </div>
        )}
        {hasSocial && (
          <div className="panel mb-24">
            <h2 className="panel-title gutter">Social</h2>
            <div className="row gap-8">
              {profile.socialInstagram && (
                <Tooltip title={`@${profile.socialInstagram}`}>
                  <IconButton
                    href={`https://instagram.com/${profile.socialInstagram}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Camera />
                  </IconButton>
                </Tooltip>
              )}
              {facebook && (
                <Tooltip title="Facebook">
                  <IconButton href={facebook.href} target="_blank" rel="noopener noreferrer">
                    <Globe />
                  </IconButton>
                </Tooltip>
              )}
              {profile.socialTwitter && (
                <Tooltip title={`@${profile.socialTwitter}`}>
                  <IconButton
                    href={`https://twitter.com/${profile.socialTwitter}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <AtSign />
                  </IconButton>
                </Tooltip>
              )}
            </div>
          </div>
        )}
        {hasMembership && (
          <div className="panel">
            <h2 className="panel-title gutter">Memberships</h2>
            <div className="stack gap-8">
              {profile.selfReportedAvsaMember && (
                <div className="row center-items gap-8">
                  <BadgeCheck size={18} style={{ color: 'var(--plum)' }} />
                  <p className="detail">AVSA member (self-reported)</p>
                </div>
              )}
              {profile.localClub && (
                <div className="row center-items gap-8">
                  <Users size={18} className="muted" />
                  <p className="detail">{profile.localClub}</p>
                </div>
              )}
              {profile.otherAffiliation && <p className="detail muted mt-8">{profile.otherAffiliation}</p>}
            </div>
          </div>
        )}
        {!profile.bio && !hasSocial && !hasMembership && (
          <div className="panel center-text">
            <p className="body-copy muted">
              {profile.isOwnProfile
                ? 'Add a bio, social links, or memberships in Settings to tell others about yourself.'
                : "This user hasn't added any details yet."}
            </p>
            {profile.isOwnProfile && (
              <Button variant="outline" onClick={() => navigate('/settings')} className="mt-16">
                Edit Profile
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="profile-sidebar">
        {profile.stats && (
          <div className="panel mb-24">
            <h2 className="panel-title gutter">Stats</h2>
            <div className="profile-stats stack gap-12">
              {[
                { icon: Flower2, label: 'public violet', count: profile.stats.totalPlants, alwaysShow: true },
                { icon: List, label: 'public list', count: profile.stats.publicLists },
                { icon: Camera, label: 'photo', count: profile.stats.photosContributed },
                { icon: MessageSquareText, label: 'review', count: profile.stats.reviewsWritten },
              ].map(
                ({ icon: Icon, label, count, alwaysShow }) =>
                  (alwaysShow || count > 0) && (
                    <Chip
                      key={label}
                      icon={<Icon />}
                      label={`${count} ${label}${count === 1 ? '' : 's'}`}
                      color={alwaysShow ? 'success' : 'default'}
                      outlined
                    />
                  ),
              )}
            </div>
          </div>
        )}
        <div className="panel">
          <h2 className="panel-title gutter">Public Lists</h2>

          {profile.lists && profile.lists.length > 0 ? (
            <div className="stack gap-16">
              {profile.lists.map((list) => (
                <div key={list.id} className="panel-flat list-summary">
                  {profile.isOwnProfile ? (
                    <Link to={`/list/${list.id}`}>
                      <ListSummary list={list} />
                    </Link>
                  ) : (
                    <ListSummary list={list} />
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="center-text py-16">
              <p className="detail muted">
                {profile.isOwnProfile ? "You haven't made any lists public yet." : 'No public lists.'}
              </p>
              {profile.isOwnProfile && (
                <Button
                  variant="outline"
                  size="small"
                  onClick={() => navigate('/collections')}
                  className="mt-16"
                >
                  Manage Lists
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ListSummary({ list }: { list: PublicProfile['lists'][number] }) {
  return (
    <div className="p-16">
      <div className="row center-items gap-12">
        <ListSwatch color={list.color} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <p className="label truncate">{list.name}</p>
          <span className="caption muted">
            {list.plantCount} {list.plantCount === 1 ? 'plant' : 'plants'}
          </span>
        </div>
      </div>
      {list.description && <p className="caption muted mt-8 truncate">{list.description}</p>}
    </div>
  );
}
