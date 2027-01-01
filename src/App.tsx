import type { UserPlantFields } from '../shared/api.ts';
/**
 * App.tsx - Main routing component
 *
 * REFACTORED VERSION:
 * All API logic has been extracted into custom hooks:
 * - usePlants() - handles plant catalog CRUD
 * - useLists() - handles user lists and list membership
 * - useUserPlants() - handles the user's personal plant instances
 *
 * This file now focuses on:
 * 1. Setting up providers (AuthProvider)
 * 2. Defining routes
 * 3. Connecting hooks to components via props
 *
 * BEFORE: ~330 lines with inline fetch calls
 * AFTER: ~120 lines focused on routing/layout
 */
import { Alert, GlobalStyles, ThemeProvider, useMediaQuery } from '@mui/material';
import { darkTheme, lightTheme } from './theme.ts';
import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, useParams, useNavigate } from 'react-router-dom';
import AuthPage from './components/AuthPage.tsx';
import LandingPage from './components/LandingPage.tsx';
import Layout from './components/Layout.tsx';
import PlantCatalog from './components/PlantCatalog.tsx';
import ListView from './components/ListView.tsx';
import PlantDetail from './components/PlantDetail.tsx';
import SettingsPage from './components/SettingsPage.tsx';
import PublicProfilePage from './components/PublicProfilePage.tsx';
import AdminDashboard from './components/AdminDashboard.tsx';
import NameReviewPage from './components/NameReviewPage.tsx';
import ForgotPasswordPage from './components/ForgotPasswordPage.tsx';
import ResetPasswordPage from './components/ResetPasswordPage.tsx';
import EmailVerifiedPage from './components/EmailVerifiedPage.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { useAuth } from './context/useAuth.ts';
import { usePlants } from './hooks/usePlants.ts';
import { useLists } from './hooks/useLists.ts';
import { useUserPlants } from './hooks/useUserPlants.ts';

/**
 * App - Root component that sets up providers
 *
 * AuthProvider must wrap everything that needs auth.
 * BrowserRouter must wrap everything that uses routing.
 */
export default function App() {
  const dark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme = dark ? darkTheme : lightTheme;

  return (
    <ThemeProvider theme={theme}>
      <GlobalStyles
        styles={{
          ':root': {
            colorScheme: theme.palette.mode,
            color: dark ? theme.palette.text.primary : '#213547',
            backgroundColor: theme.palette.background.default,
          },
        }}
      />
      <AuthProvider>
        <BrowserRouter>
          <AppContent />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

/**
 * AppContent - The actual app that uses hooks
 *
 * Separated from App because hooks (useAuth, usePlants, useLists)
 * can only be called inside their respective providers.
 */
function AppContent() {
  const { isAuthenticated, fullCatalog } = useAuth();
  const navigate = useNavigate();

  // Use our custom hooks - all the API logic is encapsulated here
  const {
    catalogPlants,
    allPlants, // Includes catalog plants (for autocomplete)
    error: catalogError,
    allPlantsError,
    allPlantsLoading, // True while lazy-loading all plants
    pagination, // Pagination metadata { page, limit, total, totalPages }
    fetchCatalogPage, // Function to fetch a specific page
    fetchAllPlants, // Lazy-load all plants when needed
    updatePlant,
    deletePlant,
    applyReviewedNames,
  } = usePlants();

  const {
    lists,
    loading: listsLoading,
    createList,
    updateList,
    deleteList,
    addUserPlantToList,
    removeUserPlantFromList,
    getListsForPlant,
    refetch: refetchLists,
  } = useLists();

  const { findOrCreateUserPlant, createCustomUserPlant, updateUserPlant, getUserPlantForCatalogPlant } =
    useUserPlants();

  const handleAddCatalogPlantToList = async (listId: number, catalogPlantId: number) => {
    const userPlant = await findOrCreateUserPlant(catalogPlantId);
    if (userPlant) await addUserPlantToList(listId, userPlant.id);
  };

  const handleCreateCustomUserPlantAndAddToList = async (
    customData: Partial<UserPlantFields>,
    listId: number,
  ) => {
    const userPlant = await createCustomUserPlant(customData);
    if (userPlant) await addUserPlantToList(listId, userPlant.id);
  };

  /**
   * Delete a plant and refresh lists
   *
   * When a plant is deleted, it might be in lists, so we refetch.
   */
  const handleDeletePlant = async (plantId: number) => {
    await deletePlant(plantId);
    await refetchLists(); // Lists might have contained this plant
  };

  const handleDeleteList = async (listId: number) => {
    await deleteList(listId);
    navigate('/');
  };

  // Show loading while any data is being fetched
  if (listsLoading) {
    return <div>Loading...</div>;
  }

  const signInPrompt = <Alert severity="info">Sign in to search the catalog and manage your plants.</Alert>;

  return (
    <Layout lists={lists} onCreateList={createList}>
      <Routes>
        {/* Catalog - browse all plants */}
        <Route
          path="/"
          element={
            !isAuthenticated ? (
              <LandingPage />
            ) : (
              <PlantCatalog
                plants={catalogPlants}
                error={catalogError}
                lists={lists}
                pagination={pagination}
                onPageChange={fetchCatalogPage}
                onAddToList={handleAddCatalogPlantToList}
                onRemoveFromList={removeUserPlantFromList}
                getUserPlantForCatalogPlant={getUserPlantForCatalogPlant}
              />
            )
          }
        />

        {/* List view - uses URL param to find the list */}
        <Route
          path="/list/:id"
          element={
            !isAuthenticated ? (
              signInPrompt
            ) : (
              <ListViewWrapper
                lists={lists}
                allPlants={allPlants}
                allPlantsError={allPlantsError}
                allPlantsLoading={allPlantsLoading}
                fetchAllPlants={fetchAllPlants}
                onRemoveFromList={removeUserPlantFromList}
                onUpdateUserPlant={updateUserPlant}
                onAddToList={handleAddCatalogPlantToList}
                onUpdateList={updateList}
                onDeleteList={handleDeleteList}
                onCreateCustomPlant={handleCreateCustomUserPlantAndAddToList}
              />
            )
          }
        />

        {/* Plant detail page */}
        <Route
          path="/plant/:id"
          element={
            !isAuthenticated ? (
              signInPrompt
            ) : (
              <PlantDetail
                lists={lists}
                onAddToList={handleAddCatalogPlantToList}
                onRemoveFromList={removeUserPlantFromList}
                onUpdateUserPlant={updateUserPlant}
                onUpdatePlant={updatePlant}
                onDeletePlant={handleDeletePlant}
                onCreateList={createList}
                getListsForPlant={getListsForPlant}
                getUserPlantForCatalogPlant={getUserPlantForCatalogPlant}
              />
            )
          }
        />

        {/* User settings page (private) */}
        <Route path="/settings" element={<SettingsPage />} />

        {/* Public user profile page */}
        <Route path="/user/:username" element={<PublicProfilePage />} />

        {/* Admin dashboard (admin only) */}
        <Route path="/admin" element={<AdminDashboard />} />
        <Route
          path="/admin/name-reviews"
          element={
            <NameReviewPage
              onReviewed={(plantId, names) => {
                if (fullCatalog) applyReviewedNames(plantId, names);
                refetchLists();
              }}
            />
          }
        />

        <Route path="/login" element={<AuthPage key="login" />} />
        <Route path="/register" element={<AuthPage key="register" register />} />

        {/* Auth pages — landings from email links */}
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/email-verified" element={<EmailVerifiedPage />} />
      </Routes>
    </Layout>
  );
}

/**
 * ListViewWrapper - Wrapper that extracts list ID from URL params
 *
 * This allows us to use a single route "/list/:id" instead of
 * dynamically creating routes for each list. This fixes issues
 * where navigating to a list URL before lists are loaded would
 * result in "no routes matched" errors.
 *
 * OPTIMIZATION: Triggers lazy-loading of all plants when visiting a list.
 * This data is needed for the "Add Plant" dialog's autocomplete.
 */
function ListViewWrapper({
  lists,
  allPlantsError,
  allPlants,
  allPlantsLoading,
  fetchAllPlants,
  onRemoveFromList,
  onUpdateUserPlant,
  onAddToList,
  onUpdateList,
  onDeleteList,
  onCreateCustomPlant,
}: Omit<React.ComponentProps<typeof ListView>, 'list'> & {
  allPlantsError: boolean;
  fetchAllPlants: () => Promise<void>;
}) {
  const { id } = useParams();
  const { fullCatalog } = useAuth();
  const list = lists.find((l) => l.id === parseInt(id ?? ''));

  // Trigger lazy-load of all plants when user visits a list
  // This data is needed for the "Add Plant" dialog
  useEffect(() => {
    if (fullCatalog) fetchAllPlants();
  }, [fetchAllPlants, fullCatalog]);

  if (!list) {
    return <div>List not found</div>;
  }

  return (
    <>
      {allPlantsError && (
        <Alert severity="error" action={<button onClick={fetchAllPlants}>Retry</button>}>
          Catalog suggestions are unavailable.
        </Alert>
      )}
      <ListView
        list={list}
        allPlants={allPlants}
        allPlantsLoading={allPlantsLoading}
        onRemoveFromList={onRemoveFromList}
        onUpdateUserPlant={onUpdateUserPlant}
        onAddToList={onAddToList}
        onUpdateList={onUpdateList}
        onDeleteList={onDeleteList}
        onCreateCustomPlant={onCreateCustomPlant}
        lists={lists}
      />
    </>
  );
}
