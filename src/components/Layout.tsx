import { SessionWarning } from './SessionStatus.tsx';
import { NotificationContext, useNotificationBar } from '../design-system/useNotification.tsx';
import { SyncIndicator } from './OfflineAccess.tsx';
import type { PlantList, Profile } from '../../shared/api.ts';
/**
 * Layout.tsx - Shared header/layout with list navigation
 *
 * Now includes authentication UI:
 * - Login button when not authenticated
 * - User avatar menu when authenticated
 */
import { useEffect } from 'react';
import {
  IconButton,
  Button,
  Avatar,
  Menu,
  MenuItem,
  Divider,
  CircularProgress,
} from '../design-system/index.ts';
import { Heart, Languages, LogOut, Settings, ShieldCheck, UserRound } from '../design-system/icons.ts';
import { Link, useNavigate, useLocation } from 'react-router';
import { authLink, isAuthPage } from '../lib/auth-navigation.ts';
import { useAuth } from '../context/useAuth.ts';
import './Layout.css';

export default function Layout({
  children,
  lists = [],
  profile,
}: {
  children: React.ReactNode;
  lists?: PlantList[];
  profile?: Profile | null;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { notify, bar } = useNotificationBar(location.key);

  // Auth state
  const { user, isAuthenticated, isAdmin, loading, signOut, limitNotice, clearLimitNotice } = useAuth();
  useEffect(() => {
    if (!limitNotice) return;
    notify(limitNotice, 'error');
    clearLimitNotice();
  }, [limitNotice, clearLimitNotice, notify]);
  const authPage = isAuthPage(location.pathname);
  const handleLogout = () => {
    // Let the form block this navigation before ending the session.
    navigate('/', { replace: true, state: { signOut: true } });
  };

  useEffect(() => {
    if (!isAuthenticated || !location.state?.signOut) return;
    navigate('/', { replace: true });
    void signOut();
  }, [isAuthenticated, location.state, navigate, signOut]);

  const wishlist = lists.find((list) => list.name === 'Wishlist');
  const wishlistPath = wishlist && `/list/${wishlist.id}`;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const inWishlist = wishlistPath && (path === wishlistPath || path === wishlistPath + '/edit');
  const inCollections = path === '/collections' || (path.startsWith('/list/') && !inWishlist);

  return (
    <NotificationContext.Provider value={notify}>
      <header className="site-header">
        <nav className="site-nav page-width" aria-label="Main">
          <Link className="site-brand" to="/">
            <img src="/violet.svg" width="36" height="36" alt="" />
            Violetteer
          </Link>
          {isAuthenticated && (
            <div className="site-tabs">
              <Link to="/" aria-current={path === '/' ? 'page' : undefined}>
                Browse Plants
              </Link>
              <Link to="/collections" aria-current={inCollections ? 'page' : undefined}>
                Collections
              </Link>
              {wishlistPath && (
                <Link to={wishlistPath} aria-current={inWishlist ? 'page' : undefined}>
                  <Heart size={18} /> Wishlist
                </Link>
              )}
            </div>
          )}
          {isAuthenticated && <SyncIndicator />}
          <div>
            {loading ? (
              <CircularProgress size={24} />
            ) : isAuthenticated ? (
              <>
                {/* User Avatar - clickable to open menu */}
                <Menu
                  header
                  trigger={
                    <IconButton aria-label="Account menu" aria-haspopup="menu">
                      <Avatar size="small" src={profile?.image} name={user?.name || user?.email} />
                    </IconButton>
                  }
                >
                  <MenuItem
                    onClick={() => {
                      if (profile?.username) {
                        navigate(`/user/${profile.username}`);
                      }
                    }}
                    disabled={!profile?.username}
                  >
                    <div>
                      <p className="detail" style={{ fontWeight: 550 }}>
                        {user?.name || 'User'}
                      </p>
                      <span className="caption muted">{user?.email}</span>
                    </div>
                  </MenuItem>
                  <Divider />
                  <MenuItem
                    onClick={() => {
                      navigate('/settings');
                    }}
                  >
                    <Settings size={18} className="mr-8" />
                    Settings
                  </MenuItem>
                  {isAdmin && (
                    <MenuItem
                      onClick={() => {
                        navigate('/admin');
                      }}
                    >
                      <ShieldCheck size={18} className="mr-8" />
                      Admin Dashboard
                    </MenuItem>
                  )}
                  {isAdmin && (
                    <MenuItem
                      onClick={() => {
                        navigate('/admin/name-reviews');
                      }}
                    >
                      <Languages size={18} className="mr-8" />
                      Review grower names
                    </MenuItem>
                  )}
                  <Divider />
                  <MenuItem onClick={handleLogout}>
                    <LogOut size={18} className="mr-8" />
                    Sign Out
                  </MenuItem>
                </Menu>
              </>
            ) : authPage ? null : (
              <Button variant="outline" to={authLink('login', location)} icon={<UserRound />}>
                Sign in
              </Button>
            )}
          </div>
        </nav>
        <SessionWarning />
        {bar}
      </header>

      {/* Page Content - flex: 1 ensures it fills remaining space */}
      <div
        className="page-width"
        style={{ flex: 1, paddingBlock: authPage ? 0 : 24, display: authPage ? 'flex' : 'block' }}
      >
        {children}
      </div>
    </NotificationContext.Provider>
  );
}
