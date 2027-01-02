import AccessControls from './admin/AccessControls.tsx';
import PhotoStorage from './PhotoStorage.tsx';
import type { AdminStats } from '../../shared/api.ts';
/**
 * AdminDashboard.tsx - Admin-only dashboard with statistics
 *
 * Displays:
 * - Summary stats cards (users, collected plants, etc.)
 * - Pie chart of most popular blossom colors in collections
 *
 * Protected: Only accessible to users with isAdmin: true
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useTheme,
  Typography,
  Box,
  Paper,
  Grid,
  CircularProgress,
  Button,
  Alert,
} from '../design-system/index.ts';
import { People, LocalFlorist, Collections, Refresh } from '../design-system/icons.ts';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  LineChart,
  Line,
} from 'recharts';
import PreviewAccountReset from './PreviewAccountReset.tsx';
import { useAuth } from '../context/useAuth.ts';

export default function AdminDashboard() {
  const { isAdmin, canResetPreviewAccounts, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { palette } = useTheme();
  const tooltipProps = {
    contentStyle: {
      backgroundColor: palette.background.paper,
      borderColor: palette.divider,
      fontSize: 12,
      padding: '4px 8px',
    },
    itemStyle: { color: palette.text.primary },
    cursor: { fill: palette.action.hover },
  };

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Redirect non-admins
  useEffect(() => {
    if (!authLoading && !isAdmin) {
      navigate('/');
    }
  }, [authLoading, isAdmin, navigate]);

  const fetchStats = useCallback(async () => {
    return fetch('/api/admin/stats', {
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error('Failed to fetch stats');
        }

        const data: AdminStats = await response.json();
        setError(null);
        setStats(data);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  // Fetch stats on mount
  useEffect(() => {
    if (isAdmin) {
      fetchStats();
    }
  }, [isAdmin, fetchStats]);

  const handleRefresh = async () => {
    try {
      setRefreshing(true);
      // Clear cache first
      await fetch('/api/admin/stats/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      // Then fetch fresh data
      setLoading(true);
      setError(null);
      await fetchStats();
    } finally {
      setRefreshing(false);
    }
  };

  // Show loading while checking auth
  if (authLoading) {
    return (
      <Box sx={{ py: 4, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  // Don't render for non-admins (redirect will happen)
  if (!isAdmin) {
    return null;
  }

  return (
    <Box sx={{ py: 4 }}>
      {/* Header */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', mb: 3 }}>
        <Typography variant="h4" component="h1" sx={{ mr: 'auto' }}>
          Admin Dashboard
        </Typography>
        {canResetPreviewAccounts && <PreviewAccountReset onReset={fetchStats} />}
        <Button variant="contained" onClick={() => navigate('/admin/name-reviews')}>
          Review grower names
        </Button>
        <Button
          variant="outlined"
          startIcon={refreshing ? <CircularProgress size={20} /> : <Refresh />}
          onClick={handleRefresh}
          disabled={refreshing || loading}
        >
          Refresh Stats
        </Button>
      </Box>

      {/* Cache indicator */}
      <AccessControls />
      <PhotoStorage review />
      {stats?.cached && stats.cachedAt && (
        <Alert severity="info" sx={{ mb: 3 }}>
          Showing cached data from {new Date(stats.cachedAt).toLocaleString()}. Click Refresh to update.
        </Alert>
      )}

      {/* Error state */}
      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* Loading state */}
      {loading ? (
        <Box sx={{ textAlign: 'center', py: 8 }}>
          <CircularProgress />
          <Typography sx={{ mt: 2 }} color="text.secondary">
            Loading statistics...
          </Typography>
        </Box>
      ) : stats ? (
        <>
          {/* Stats Overview Card - contains stats and charts */}
          <Paper sx={{ p: 3 }}>
            <Typography variant="h6" gutterBottom>
              Statistics Overview
            </Typography>
            <Grid container spacing={3} sx={{ mb: 4 }}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Box sx={{ textAlign: 'center' }}>
                  <People sx={{ fontSize: 32, color: 'primary.main', mb: 0.5 }} />
                  <Typography variant="h5">{stats.totalUsers.toLocaleString()}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Registered Users
                  </Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Box sx={{ textAlign: 'center' }}>
                  <LocalFlorist sx={{ fontSize: 32, color: 'success.main', mb: 0.5 }} />
                  <Typography variant="h5">{stats.totalCatalogPlants.toLocaleString()}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Catalog Varieties
                  </Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Box sx={{ textAlign: 'center' }}>
                  <Collections sx={{ fontSize: 32, color: 'secondary.main', mb: 0.5 }} />
                  <Typography variant="h5">{stats.totalCollectedPlants.toLocaleString()}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Plants in Collections
                  </Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Box sx={{ textAlign: 'center' }}>
                  <Box
                    sx={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: `linear-gradient(135deg, ${palette.secondary.main}, ${palette.primary.main}, ${palette.info.main})`,
                      mx: 'auto',
                      mb: 0.5,
                    }}
                  />
                  <Typography variant="h5">{stats.colorStats.length}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Color Categories
                  </Typography>
                </Box>
              </Grid>
            </Grid>

            {/* Charts Row - side by side */}
            <Box sx={{ display: 'flex', gap: 3, borderTop: '1px solid', borderColor: 'divider', pt: 3 }}>
              {/* Color Popularity Pie Chart - grows to fill available space */}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h6" gutterBottom>
                  Blossom Colors in Collections
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Distribution of flower colors in user collections
                </Typography>

                {stats.colorStats.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <PieChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
                      <Pie
                        data={stats.colorStats}
                        dataKey="count"
                        nameKey="displayName"
                        cx="50%"
                        cy="50%"
                        outerRadius={100}
                        label={({ cx, cy, midAngle = 0, outerRadius, name: displayName, percent = 0 }) => {
                          const RADIAN = Math.PI / 180;
                          const radius = outerRadius + 25;
                          const x = cx + radius * Math.cos(-midAngle * RADIAN);
                          const y = cy + radius * Math.sin(-midAngle * RADIAN);
                          return (
                            <text
                              x={x}
                              y={y}
                              fill={palette.text.primary}
                              textAnchor={x > cx ? 'start' : 'end'}
                              dominantBaseline="central"
                              fontSize={12}
                            >
                              {`${displayName} (${(percent * 100).toFixed(0)}%)`}
                            </text>
                          );
                        }}
                        labelLine={{ stroke: palette.text.secondary }}
                      >
                        {stats.colorStats.map((entry, index) => {
                          const isLightColor = entry.name === 'white' || entry.color === '#FFFFFF';
                          return (
                            <Cell
                              key={`cell-${index}`}
                              fill={entry.color || palette.primary.main}
                              stroke={isLightColor ? palette.text.secondary : palette.background.paper}
                              strokeWidth={2}
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip formatter={(value, name) => [`${value} plants`, name]} {...tooltipProps} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <Box sx={{ textAlign: 'center', py: 8 }}>
                    <Typography color="text.secondary">No collection data yet.</Typography>
                  </Box>
                )}
              </Box>

              {/* Collection Index Bar Chart */}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h6" gutterBottom>
                  Collection Index by Color
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Above 1.0 = over-collected; below 1.0 = under-collected
                </Typography>

                {stats.colorStats.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart
                      data={stats.colorStats
                        .filter((c) => c.collectionIndex > 0)
                        .sort((a, b) => b.collectionIndex - a.collectionIndex)}
                      layout="vertical"
                      margin={{ top: 5, right: 20, left: 80, bottom: 5 }}
                    >
                      <CartesianGrid stroke={palette.divider} strokeDasharray="3 3" />
                      <XAxis
                        stroke={palette.text.secondary}
                        type="number"
                        domain={[0, 'auto']}
                        tickFormatter={(value) => value.toFixed(1)}
                      />
                      <YAxis
                        stroke={palette.text.secondary}
                        type="category"
                        dataKey="displayName"
                        width={70}
                        tick={{ fontSize: 11 }}
                      />
                      <Tooltip
                        formatter={(value, name, props) => {
                          const item = props.payload;
                          return [
                            `${Number(value).toFixed(2)}x (${item.collectionPct}% collected vs ${item.catalogPct}% available)`,
                            'Index',
                          ];
                        }}
                        {...tooltipProps}
                      />
                      <ReferenceLine x={1} stroke={palette.text.secondary} strokeDasharray="3 3" />
                      <Bar dataKey="collectionIndex" name="Collection Index">
                        {stats.colorStats
                          .filter((c) => c.collectionIndex > 0)
                          .sort((a, b) => b.collectionIndex - a.collectionIndex)
                          .map((entry, index) => (
                            <Cell
                              key={`bar-${index}`}
                              fill={entry.color || palette.primary.main}
                              stroke={
                                entry.name === 'white' || entry.color === '#FFFFFF'
                                  ? palette.text.secondary
                                  : undefined
                              }
                              strokeWidth={entry.name === 'white' || entry.color === '#FFFFFF' ? 1 : 0}
                            />
                          ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <Box sx={{ textAlign: 'center', py: 8 }}>
                    <Typography color="text.secondary">
                      Not enough data to calculate collection index.
                    </Typography>
                  </Box>
                )}
              </Box>
            </Box>
          </Paper>

          {/* Sticktite by Year Chart */}
          <Paper sx={{ p: 3, mt: 3 }}>
            <Typography variant="h6" gutterBottom>
              Sticktite Varieties by Registration Year
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Number of sticktite varieties registered each year
            </Typography>
            {stats.sticktiteYearStats && stats.sticktiteYearStats.length > 0 ? (
              <Box sx={{ height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.sticktiteYearStats}>
                    <CartesianGrid stroke={palette.divider} strokeDasharray="3 3" />
                    <XAxis stroke={palette.text.secondary} dataKey="year" />
                    <YAxis stroke={palette.text.secondary} allowDecimals={false} />
                    <Tooltip {...tooltipProps} />
                    <Line
                      type="monotone"
                      dataKey="count"
                      stroke={palette.primary.main}
                      strokeWidth={2}
                      dot={{ fill: palette.primary.main, r: 4 }}
                      name="Varieties"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </Box>
            ) : (
              <Box sx={{ textAlign: 'center', py: 4 }}>
                <Typography color="text.secondary">
                  No sticktite data available.
                  {!stats.sticktiteYearStats && ' (Field missing from API response - refresh stats)'}
                </Typography>
              </Box>
            )}
          </Paper>
        </>
      ) : null}
    </Box>
  );
}
