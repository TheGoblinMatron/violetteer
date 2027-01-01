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
import { useState } from 'react';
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
import { authLink } from '../lib/auth-navigation.ts';
import { useAuth } from '../context/useAuth.ts';
import { useProfile } from '../hooks/useProfile.ts';
import './Catalog.css';

export default function Layout({
  children,
  lists = [],
  onCreateList,
}: {
  children: React.ReactNode;
  lists?: PlantList[];
  onCreateList: Lists['createList'];
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  // Auth state
  const { user, isAuthenticated, isAdmin, loading, signOut, readOnly } = useAuth();
  const { profile } = useProfile();
  const authPage = /^\/(login|register|forgot-password|reset-password|email-verified)\/?$/i.test(
    location.pathname,
  );
  const [userMenuAnchor, setUserMenuAnchor] = useState<HTMLElement | null>(null);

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
            ) : authPage ? null : (
              <Button
                variant="outlined"
                startIcon={<PersonOutlined />}
                sx={{
                  textTransform: 'none',
                  borderRadius: 2,
                  color: 'var(--plum)',
                  borderColor: 'var(--stroke)',
                }}
                component={Link}
                to={authLink('login', location)}
              >
                Sign in
              </Button>
            )}
          </Box>
        </nav>
      </header>

      {/* Page Content - flex: 1 ensures it fills remaining space */}
      <Box sx={{ flex: 1, py: authPage ? 0 : 3, display: authPage ? 'flex' : 'block' }}>{children}</Box>

      {/* Create List Dialog */}
      <CreateListDialog
        open={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        onSubmit={handleCreateList}
      />
    </>
  );
}
