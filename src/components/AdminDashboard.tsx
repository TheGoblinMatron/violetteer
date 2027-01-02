import AccessControls from './admin/AccessControls.tsx';
import PhotoStorage from './PhotoStorage.tsx';
import type { AdminStats } from '../../shared/api.ts';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { CircularProgress, Button, Alert } from '../design-system/index.ts';
import { Flower2, Library, RefreshCw, Users } from '../design-system/icons.ts';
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

const tooltipProps = {
  contentStyle: {
    backgroundColor: 'var(--surface)',
    borderColor: 'var(--rule)',
    fontSize: 12,
    padding: '4px 8px',
  },
  itemStyle: { color: 'var(--ink)' },
  cursor: { fill: 'var(--hover)' },
};

async function loadStats(refresh: boolean, signal: AbortSignal): Promise<AdminStats> {
  if (refresh) {
    const cleared = await fetch('/api/admin/stats/refresh', { method: 'POST', signal });
    if (!cleared.ok) throw new Error('Could not clear statistics cache');
  }
  const response = await fetch('/api/admin/stats', { signal });
  if (!response.ok) throw new Error('Could not load statistics');
  return response.json();
}

export default function AdminDashboard() {
  const { isAdmin, canResetPreviewAccounts, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Redirect non-admins
  useEffect(() => {
    if (!authLoading && !isAdmin) {
      navigate('/');
    }
  }, [authLoading, isAdmin, navigate]);

  const [request, setRequest] = useState({ refresh: false });
  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    const { signal } = controller;
    loadStats(request.refresh, signal)
      .then((data) => {
        if (!signal.aborted) setStats(data);
      })
      .catch(() => {
        if (!signal.aborted)
          setError(
            request.refresh
              ? 'Could not refresh statistics. Try again.'
              : 'Could not load statistics. Try again.',
          );
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [isAdmin, request]);

  function reloadStats(refresh: boolean) {
    setLoading(true);
    setError(null);
    setRequest({ refresh });
  }

  // Show loading while checking auth
  if (authLoading) {
    return (
      <div className="py-32 center-text">
        <CircularProgress />
      </div>
    );
  }

  // Don't render for non-admins (redirect will happen)
  if (!isAdmin) {
    return null;
  }

  const colorTotal = stats?.colorStats.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const indexedColors = (stats?.colorStats ?? [])
    .filter((color) => color.collectionIndex > 0)
    .sort((a, b) => b.collectionIndex - a.collectionIndex);

  return (
    <div className="py-32">
      {/* Header */}
      <div className="row wrap gap-16 center-items mb-24">
        <h1 className="page-title" style={{ marginRight: 'auto' }}>
          Admin Dashboard
        </h1>
        {canResetPreviewAccounts && <PreviewAccountReset onReset={() => reloadStats(false)} />}
        <Button variant="primary" onClick={() => navigate('/admin/name-reviews')}>
          Review grower names
        </Button>
        <Button
          variant="outline"
          onClick={() => reloadStats(true)}
          disabled={loading}
          icon={loading ? <CircularProgress size={20} /> : <RefreshCw />}
        >
          Refresh Stats
        </Button>
      </div>

      {/* Cache indicator */}
      <AccessControls />
      <PhotoStorage review />
      {stats?.cached && stats.cachedAt && (
        <Alert severity="info" className="mb-24">
          Showing cached data from {new Date(stats.cachedAt).toLocaleString()}. Click Refresh to update.
        </Alert>
      )}

      {/* Error state */}
      {error && (
        <Alert severity="error" className="mb-24">
          {error}
        </Alert>
      )}

      {/* Loading state */}
      {loading && !stats ? (
        <div className="center-text" style={{ paddingBlock: 64 }}>
          <CircularProgress />
          <p className="body-copy muted mt-16">Loading statistics...</p>
        </div>
      ) : stats ? (
        <>
          {/* Stats Overview Card - contains stats and charts */}
          <div className="panel">
            <h2 className="panel-title gutter">Statistics Overview</h2>
            <div className="stat-grid mb-32">
              {[
                { label: 'Registered Users', value: stats.totalUsers, icon: <Users color="var(--plum)" /> },
                {
                  label: 'Catalog Varieties',
                  value: stats.totalCatalogPlants,
                  icon: <Flower2 color="var(--success)" />,
                },
                {
                  label: 'Plants in Collections',
                  value: stats.totalCollectedPlants,
                  icon: <Library color="var(--secondary)" />,
                },
                {
                  label: 'Color Categories',
                  value: stats.colorStats.length,
                  icon: <span className="stat-colors" />,
                },
              ].map(({ label, value, icon }) => (
                <div key={label} className="center-text">
                  {icon}
                  <p className="section-title">{value.toLocaleString()}</p>
                  <p className="detail muted">{label}</p>
                </div>
              ))}
            </div>

            <div className="stat-charts">
              {/* Color Popularity Pie Chart - grows to fill available space */}
              <div>
                <h2 className="panel-title gutter">Blossom Colors in Collections</h2>
                <p className="detail muted mb-16">Distribution of flower colors in user collections</p>

                {colorTotal > 0 ? (
                  <div className="stack gap-12">
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Pie data={stats.colorStats} dataKey="count" nameKey="displayName" outerRadius="95%">
                          {stats.colorStats.map((entry, index) => {
                            const isLightColor = entry.name === 'white' || entry.color === '#FFFFFF';
                            return (
                              <Cell
                                key={`cell-${index}`}
                                fill={entry.color || 'var(--plum)'}
                                stroke={isLightColor ? 'var(--muted)' : 'var(--surface)'}
                                strokeWidth={2}
                              />
                            );
                          })}
                        </Pie>
                        <Tooltip formatter={(value, name) => [`${value} plants`, name]} {...tooltipProps} />
                      </PieChart>
                    </ResponsiveContainer>
                    <ul className="color-legend">
                      {stats.colorStats.map((item) => (
                        <li key={item.name}>
                          <span aria-hidden style={{ backgroundColor: item.color || 'var(--plum)' }} />
                          {item.displayName} {Math.round((item.count * 100) / colorTotal)}%
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="center-text" style={{ paddingBlock: 64 }}>
                    <p className="body-copy muted">No collection data yet.</p>
                  </div>
                )}
              </div>

              {/* Collection Index Bar Chart */}
              <div>
                <h2 className="panel-title gutter">Collection Index by Color</h2>
                <p className="detail muted mb-16">Above 1.0 = over-collected; below 1.0 = under-collected</p>

                {indexedColors.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart
                      data={indexedColors}
                      layout="vertical"
                      margin={{ top: 5, right: 16, left: 0, bottom: 5 }}
                    >
                      <CartesianGrid stroke="var(--rule)" strokeDasharray="3 3" />
                      <XAxis
                        stroke="var(--muted)"
                        type="number"
                        domain={[0, 'auto']}
                        tickFormatter={(value) => value.toFixed(1)}
                      />
                      <YAxis
                        stroke="var(--muted)"
                        type="category"
                        dataKey="displayName"
                        width={82}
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
                      <ReferenceLine x={1} stroke="var(--muted)" strokeDasharray="3 3" />
                      <Bar dataKey="collectionIndex" name="Collection Index">
                        {indexedColors.map((entry, index) => (
                          <Cell
                            key={`bar-${index}`}
                            fill={entry.color || 'var(--plum)'}
                            stroke={
                              entry.name === 'white' || entry.color === '#FFFFFF' ? 'var(--muted)' : undefined
                            }
                            strokeWidth={entry.name === 'white' || entry.color === '#FFFFFF' ? 1 : 0}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="center-text" style={{ paddingBlock: 64 }}>
                    <p className="body-copy muted">Not enough data to calculate collection index.</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sticktite by Year Chart */}
          <div className="panel mt-24">
            <h2 className="panel-title gutter">Sticktite Varieties by Registration Year</h2>
            <p className="detail muted mb-16">Number of sticktite varieties registered each year</p>
            {stats.sticktiteYearStats && stats.sticktiteYearStats.length > 0 ? (
              <div style={{ height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.sticktiteYearStats}>
                    <CartesianGrid stroke="var(--rule)" strokeDasharray="3 3" />
                    <XAxis stroke="var(--muted)" dataKey="year" />
                    <YAxis stroke="var(--muted)" allowDecimals={false} />
                    <Tooltip {...tooltipProps} />
                    <Line
                      type="monotone"
                      dataKey="count"
                      stroke="var(--plum)"
                      strokeWidth={2}
                      dot={{ fill: 'var(--plum)', r: 4 }}
                      name="Varieties"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="center-text py-32">
                <p className="body-copy muted">
                  No sticktite data available.
                  {!stats.sticktiteYearStats && ' (Field missing from API response - refresh stats)'}
                </p>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
