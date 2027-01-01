import { SyncIndicator } from './OfflineAccess.tsx';
import type { PlantList, ListFields } from '../../shared/api.ts';
import type { Lists } from './props.ts';
/**
 * Layout.tsx - Shared header/layout with list navigation
 *
 * Now includes authentication UI:
 * - Login button when not authenticated
 * - User avatar menu when authenticated
 */
import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Tabs,
  Tab,
  IconButton,
  Button,
  Avatar,
  Menu,
  MenuItem,
  Divider,
  CircularProgress,
} from '@mui/material';
import { Add, Logout, PersonOutlined, Settings, AdminPanelSettings, Translate } from '@mui/icons-material';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import CreateListDialog from './CreateListDialog.tsx';
import AuthDialog from './AuthDialog.tsx';
import { useAuth } from '../context/useAuth.ts';
import { useProfile } from '../hooks/useProfile.ts';
import './Catalog.css';

export default function Layout({
  children,
  lists = [],
  onCreateList,
  authMode,
  setAuthMode,
}: {
  children: React.ReactNode;
  authMode: 'login' | 'register' | null;
  setAuthMode: (mode: 'login' | 'register' | null) => void;
  lists?: PlantList[];
  onCreateList: Lists['createList'];
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  // Auth state
  const { user, isAuthenticated, isAdmin, loading, signOut, readOnly } = useAuth();
  const { profile } = useProfile();
  const [authDialogBanner, setAuthDialogBanner] = useState('');
  const dialogMode = authDialogBanner ? 'login' : authMode;
  const [userMenuAnchor, setUserMenuAnchor] = useState<HTMLElement | null>(null);

  // Detect post-reset arrival: ?passwordReset=success means the user just
  // finished a reset flow. Auto-open the sign-in dialog with a banner so
  // they don't have to hunt for the sign-in button.
  const resetComplete =
    !isAuthenticated && new URLSearchParams(location.search).get('passwordReset') === 'success';
  const [previousReset, setPreviousReset] = useState(false);
  if (resetComplete !== previousReset) {
    setPreviousReset(resetComplete);
    if (resetComplete) {
      setAuthDialogBanner('Password reset! Sign in with your new password.');
    }
  }
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (resetComplete) {
      // Clear the param so a refresh doesn't re-open the dialog
      params.delete('passwordReset');
      const newSearch = params.toString();
      navigate({ pathname: location.pathname, search: newSearch ? `?${newSearch}` : '' }, { replace: true });
    }
  }, [location.search, location.pathname, navigate, resetComplete]);

  const handleTabChange = (event: React.SyntheticEvent, newValue: string) => {
    navigate(newValue);
  };

  const handleCreateList = async (listData: ListFields) => {
    await onCreateList(listData);
    setShowCreateDialog(false);
  };

  // Handle user menu
  const handleUserMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    setUserMenuAnchor(event.currentTarget);
  };

  const handleUserMenuClose = () => {
    setUserMenuAnchor(null);
  };

  const handleLogout = async () => {
    handleUserMenuClose();
    // Sign-out remounts the router with a new account scope. Leave private routes first.
    navigate('/', { replace: true });
    await signOut();
  };

  // Build tabs from lists
  // Only show list tabs when authenticated
  const tabs = [
    { label: 'Browse Plants', value: '/' },
    ...(isAuthenticated
      ? lists.map((list) => ({
          label: list.name,
          value: `/list/${list.id}`,
        }))
      : []),
  ];

  // Only highlight a tab if the current path matches one of the tabs
  // This prevents MUI warnings when on pages like /plant/:id
  const currentTabValue = tabs.some((tab) => tab.value === location.pathname) ? location.pathname : false;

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
    <>
      <header className="site-header">
        <nav className="site-nav browse-width" aria-label="Main">
          <Link className="site-brand" to="/">
            <img src="/violet.svg" width="36" height="36" alt="" />
            Violetteer
          </Link>
          {/* Navigation Tabs */}
          {isAuthenticated && (
            <Box className="site-tabs">
              <Tabs
                value={currentTabValue}
                onChange={handleTabChange}
                variant="scrollable"
                scrollButtons="auto"
                sx={{ flex: 1 }}
              >
                {tabs.map((tab) => (
                  <Tab key={tab.value} label={tab.label} value={tab.value} />
                ))}
              </Tabs>
              {!readOnly && (
                <IconButton color="primary" onClick={() => setShowCreateDialog(true)} title="Create new list">
                  <Add />
                </IconButton>
              )}
            </Box>
          )}
          {isAuthenticated && <SyncIndicator />}
          <Box sx={{ ml: 'auto' }}>
            {loading ? (
              <CircularProgress size={24} />
            ) : isAuthenticated ? (
              <>
                {/* User Avatar - clickable to open menu */}
                <IconButton aria-label="Account menu" onClick={handleUserMenuOpen}>
                  <Avatar
                    src={profile?.image ?? undefined}
                    sx={{ bgcolor: 'primary.main', width: 36, height: 36 }}
                  >
                    {getUserInitials()}
                  </Avatar>
                </IconButton>

                {/* User Menu Dropdown */}
                <Menu
                  anchorEl={userMenuAnchor}
                  open={Boolean(userMenuAnchor)}
                  onClose={handleUserMenuClose}
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                  transformOrigin={{ vertical: 'top', horizontal: 'right' }}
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
            ) : (
              /* Login Button */
              <Button
                variant="outlined"
                startIcon={<PersonOutlined />}
                sx={{
                  textTransform: 'none',
                  borderRadius: 2,
                  color: 'var(--plum)',
                  borderColor: 'var(--stroke)',
                }}
                onClick={() => setAuthMode('login')}
              >
                Sign in
              </Button>
            )}
          </Box>
        </nav>
      </header>

      {/* Page Content - flex: 1 ensures it fills remaining space */}
      <Box sx={{ flex: 1, py: 3 }}>{children}</Box>

      {/* Create List Dialog */}
      <CreateListDialog
        open={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        onSubmit={handleCreateList}
      />

      {/* Auth Dialog (Login/Register) */}
      <AuthDialog
        key={dialogMode ?? 'closed'}
        open={dialogMode !== null}
        initialMode={dialogMode ?? 'login'}
        onClose={() => {
          setAuthMode(null);
          setAuthDialogBanner('');
        }}
        initialBanner={authDialogBanner}
      />
    </>
  );
}
