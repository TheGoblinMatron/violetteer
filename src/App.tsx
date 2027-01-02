import { ShellUpdate } from './components/ShellUpdate.tsx';
import type { AddPlants, PlantChoice } from './components/props.ts';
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
import { namesFor } from '../shared/cultivarNames.ts';
import { Alert, Button, ConfirmDialog } from './design-system/index.ts';
import { DesignProvider } from './design-system/DesignProvider.tsx';
import { useEffect, useState } from 'react';
import {
  createBrowserRouter,
  RouterProvider,
  Navigate,
  Outlet,
  Routes,
  Route,
  useParams,
  useLocation,
} from 'react-router-dom';
import { authLink, isCatalogLink } from './lib/auth-navigation.ts';
import AuthPage from './components/AuthPage.tsx';
import LandingPage from './components/LandingPage.tsx';
import Layout from './components/Layout.tsx';
import PlantCatalog from './components/PlantCatalog.tsx';
import { ListEditorPage } from './components/ListForm.tsx';
import CollectionGallery from './components/CollectionGallery.tsx';
import ListView from './components/ListView.tsx';
import PlantEditorPage from './components/PlantEditorPage.tsx';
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

// A data router lets forms block navigation, including browser Back and Forward.
const router = createBrowserRouter([{ path: '*', element: <AppContent /> }]);

export default function App() {
  return (
    <DesignProvider>
      <ShellUpdate />
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </DesignProvider>
  );
}

// Only these pages are shared with visitors. Add new app pages to SignedInApp.
const publicRoutes = (
  <>
    {/* Public user profile page */}
    <Route path="/user/:username" element={<PublicProfilePage />} />

    <Route path="/login" element={<AuthPage key="login" />} />
    <Route path="/register" element={<AuthPage key="register" register />} />

    {/* Auth pages — landings from email links */}
    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route path="/email-verified" element={<EmailVerifiedPage />} />
  </>
);

function AppContent() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (isAuthenticated) return <SignedInApp />;

  return (
    <Layout>
      <Routes>
        {publicRoutes}
        {!isCatalogLink(location.search) && <Route path="/" element={<LandingPage />} />}
        <Route path="*" element={<Navigate replace to={authLink('login', location)} />} />
      </Routes>
    </Layout>
  );
}

function SignedInApp() {
  const { fullCatalog, readOnly } = useAuth();
  const location = useLocation();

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
    savePlant,
    deletePlant,
    applyReviewedNames,
  } = usePlants();

  const {
    findOrCreateUserPlant,
    createCustomUserPlant,
    getUserPlantForCatalogPlant,
    lists,
    loading: listsLoading,
    error: listsError,
    saveList,
    deleteList,
    linkUserPlant,
    removeUserPlantFromList,
    saveMemberships,
    updateUserPlant,
    refetch: refetchLists,
  } = useLists();

  // Keep private collection searches within the current signed-in session.
  const [gallery, setGallery] = useState({ query: '', byName: false });

  const [removal, setRemoval] = useState<{
    listId: number;
    userPlantId: number;
    locationKey: string;
  } | null>(null);
  const removalList = lists.find((list) => list.id === removal?.listId);
  const removalPlant = removalList?.listPlants.find(
    (entry) => entry.userPlantId === removal?.userPlantId,
  )?.userPlant;

  // Browser history and access changes must dismiss a stale confirmation.
  if (removal && (removal.locationKey !== location.key || readOnly || !removalPlant)) {
    setRemoval(null);
  }

  const requestRemoval = (listId: number, userPlantId: number) => {
    setRemoval({ listId, userPlantId, locationKey: location.key });
  };

  const handleAddPlants: AddPlants = async (listId, choices) => {
    const failed: PlantChoice[] = [];
    for (const choice of choices) {
      const userPlant =
        choice.userPlant ??
        (choice.catalogId !== undefined
          ? await findOrCreateUserPlant(choice.catalogId)
          : await createCustomUserPlant({ customName: choice.name }));
      if (!userPlant || !(await linkUserPlant(listId, userPlant))) {
        failed.push({ ...choice, userPlant: userPlant ?? undefined });
      }
    }
    return failed;
  };

  const handleAddCatalogPlantToList = async (listId: number, catalogId: number) => {
    const plant = await findOrCreateUserPlant(catalogId);
    return plant ? linkUserPlant(listId, plant) : false;
  };

  /**
   * Delete a plant and refresh lists
   *
   * When a plant is deleted, it might be in lists, so we refetch.
   */
  const handleDeletePlant = async (plantId: number) => {
    if (!(await deletePlant(plantId))) return false;
    void refetchLists();
    return true;
  };

  // Show loading while any data is being fetched
  if (listsLoading) {
    return <div>Loading...</div>;
  }

  const listEditor = (
    <ListEditorPage
      lists={lists}
      saveList={saveList}
      deleteList={deleteList}
      onAddToList={handleAddCatalogPlantToList}
    />
  );

  return (
    <Layout lists={lists}>
      {removal && removalList && removalPlant && (
        <ConfirmDialog
          title="Remove plant?"
          confirmLabel="Remove"
          destructive
          errorMessage="Could not remove the plant. Please try again."
          onClose={() => setRemoval((current) => (current === removal ? null : current))}
          onConfirm={() => removeUserPlantFromList(removal.listId, removal.userPlantId)}
        >
          Remove{' '}
          <strong>
            {removalPlant.catalogPlant
              ? namesFor(removalPlant.catalogPlant).listing
              : removalPlant.customName || 'this plant'}
          </strong>{' '}
          from <strong>{removalList.name}</strong>? Your notes and plant history will be kept.
        </ConfirmDialog>
      )}
      <Routes>
        {publicRoutes}
        {/* Catalog - browse all plants */}
        <Route
          path="/"
          element={
            <PlantCatalog
              plants={catalogPlants}
              error={catalogError}
              lists={lists}
              pagination={pagination}
              onPageChange={fetchCatalogPage}
              onAddToList={handleAddCatalogPlantToList}
              onRemoveFromList={requestRemoval}
              getUserPlantForCatalogPlant={getUserPlantForCatalogPlant}
            />
          }
        />

        <Route
          path="/collections"
          element={
            <CollectionGallery
              filters={gallery}
              onFilter={setGallery}
              lists={lists}
              error={listsError}
              retry={refetchLists}
            />
          }
        />
        <Route
          element={
            <div className="page-medium">
              <Outlet />
            </div>
          }
        >
          <Route path="/list/new" element={listEditor} />
          <Route path="/list/:id/edit" element={listEditor} />
          <Route path="/plant/new" element={<PlantEditorPage onSave={savePlant} />} />
          <Route path="/plant/:id/edit" element={<PlantEditorPage onSave={savePlant} />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>

        {/* List view - uses URL param to find the list */}
        <Route
          path="/list/:id"
          element={
            <ListViewWrapper
              lists={lists}
              allPlants={allPlants}
              allPlantsError={allPlantsError}
              allPlantsLoading={allPlantsLoading}
              fetchAllPlants={fetchAllPlants}
              onRemoveFromList={requestRemoval}
              onUpdateUserPlant={updateUserPlant}
              onAddPlants={handleAddPlants}
            />
          }
        />

        {/* Plant detail page */}
        <Route
          path="/plant/:id"
          element={
            <PlantDetail
              lists={lists}
              onUpdateUserPlant={updateUserPlant}
              onDeletePlant={handleDeletePlant}
              onSaveMemberships={saveMemberships}
              listsError={listsError}
              retry={refetchLists}
              getUserPlantForCatalogPlant={getUserPlantForCatalogPlant}
            />
          }
        />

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

        <Route path="*" element={<Alert severity="info">Page not found.</Alert>} />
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
  onAddPlants,
}: Omit<React.ComponentProps<typeof ListView>, 'list'>) {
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
        <Alert severity="error" action={<Button onClick={fetchAllPlants}>Retry</Button>}>
          Catalog suggestions are unavailable.
        </Alert>
      )}
      <ListView
        key={list.id}
        allPlantsError={allPlantsError}
        fetchAllPlants={fetchAllPlants}
        list={list}
        allPlants={allPlants}
        allPlantsLoading={allPlantsLoading}
        onRemoveFromList={onRemoveFromList}
        onUpdateUserPlant={onUpdateUserPlant}
        onAddPlants={onAddPlants}
        lists={lists}
      />
    </>
  );
}
