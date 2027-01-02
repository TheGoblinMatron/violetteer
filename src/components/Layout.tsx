import { SessionWarning } from './SessionStatus.tsx';
import { NotificationContext, useNotificationBar } from '../design-system/useNotification.tsx';
import { SyncIndicator } from './OfflineAccess.tsx';
import type { PlantList } from '../../shared/api.ts';
/**
 * Layout.tsx - Shared header/layout with list navigation
 *
 * Now includes authentication UI:
 * - Login button when not authenticated
 * - User avatar menu when authenticated
 */
import { useEffect, useState } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Button,
  Avatar,
  Menu,
  MenuItem,
  Divider,
  CircularProgress,
} from '../design-system/index.ts';
import {
  FavoriteBorder,
  Logout,
  PersonOutlined,
  Settings,
  AdminPanelSettings,
  Translate,
} from '../design-system/icons.ts';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { authLink, isAuthPage } from '../lib/auth-navigation.ts';
import { headerPanel } from '../theme.ts';
import { useAuth } from '../context/useAuth.ts';
import { useProfile } from '../hooks/useProfile.ts';
import './Catalog.css';

export default function Layout({ children, lists = [] }: { children: React.ReactNode; lists?: PlantList[] }) {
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
  const { profile } = useProfile();
  const authPage = isAuthPage(location.pathname);
  const [userMenuAnchor, setUserMenuAnchor] = useState<HTMLElement | null>(null);

  // Handle user menu
  const handleUserMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    setUserMenuAnchor(event.currentTarget);
  };

  const handleUserMenuClose = () => {
    setUserMenuAnchor(null);
  };

  const handleLogout = () => {
    handleUserMenuClose();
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

  /**
   * Get user initials for avatar
   * Uses first letter of name, or first letter of email
   */
  const getUserInitials = () => {
    if (!user) return '?';
    if (user.name) return user.name[0].toUpperCase();
    if (user.email) return user.email[0].toUpperCase();
    return '?';
  };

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
                  <FavoriteBorder fontSize="small" /> Wishlist
                </Link>
              )}
            </div>
          )}
          {isAuthenticated && <SyncIndicator />}
          <Box sx={{ ml: 'auto' }}>
            {loading ? (
              <CircularProgress size={24} />
            ) : isAuthenticated ? (
              <>
                {/* User Avatar - clickable to open menu */}
                <IconButton
                  aria-label="Account menu"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(userMenuAnchor)}
                  onClick={handleUserMenuOpen}
                >
                  <Avatar
                    src={profile?.image ?? undefined}
                    sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', width: 36, height: 36 }}
                  >
                    {getUserInitials()}
                  </Avatar>
                </IconButton>

                {/* User Menu Dropdown */}
                <Menu
                  anchorEl={userMenuAnchor?.closest('nav') ?? userMenuAnchor}
                  open={Boolean(userMenuAnchor)}
                  onClose={handleUserMenuClose}
                  {...headerPanel.position}
                  slotProps={{ paper: { sx: headerPanel.paper } }}
                >
                  <MenuItem
                    onClick={() => {
                      if (profile?.username) {
                        handleUserMenuClose();
                        navigate(`/user/${profile.username}`);
                      }
                    }}
                    sx={{
                      opacity: 1,
                      cursor: profile?.username ? 'pointer' : 'default',
                      '&:hover': {
                        backgroundColor: profile?.username ? undefined : 'transparent',
                      },
                    }}
                  >
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 'medium' }}>
                        {user?.name || 'User'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {user?.email}
                      </Typography>
                    </Box>
                  </MenuItem>
                  <Divider />
                  <MenuItem
                    onClick={() => {
                      handleUserMenuClose();
                      navigate('/settings');
                    }}
                  >
                    <Settings fontSize="small" sx={{ mr: 1 }} />
                    Settings
                  </MenuItem>
                  {isAdmin && (
                    <MenuItem
                      onClick={() => {
                        handleUserMenuClose();
                        navigate('/admin');
                      }}
                    >
                      <AdminPanelSettings fontSize="small" sx={{ mr: 1 }} />
                      Admin Dashboard
                    </MenuItem>
                  )}
                  {isAdmin && (
                    <MenuItem
                      onClick={() => {
                        handleUserMenuClose();
                        navigate('/admin/name-reviews');
                      }}
                    >
                      <Translate fontSize="small" sx={{ mr: 1 }} />
                      Review grower names
                    </MenuItem>
                  )}
                  <Divider />
                  <MenuItem onClick={handleLogout}>
                    <Logout fontSize="small" sx={{ mr: 1 }} />
                    Sign Out
                  </MenuItem>
                </Menu>
              </>
            ) : authPage ? null : (
              <Button
                variant="outlined"
                startIcon={<PersonOutlined />}
                component={Link}
                to={authLink('login', location)}
              >
                Sign in
              </Button>
            )}
          </Box>
        </nav>
        <SessionWarning />
        {bar}
      </header>

      {/* Page Content - flex: 1 ensures it fills remaining space */}
      <Box
        className="page-width"
        sx={{ flex: 1, py: authPage ? 0 : 3, display: authPage ? 'flex' : 'block' }}
      >
        {children}
      </Box>
    </NotificationContext.Provider>
  );
}
