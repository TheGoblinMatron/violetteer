import type { Profile, ProfileFields } from '../../shared/api.ts';
/**
 * useProfile - Custom hook for managing user profile data
 *
 * Handles:
 * - Fetching the current user's profile
 * - Updating profile fields
 * - Checking username availability
 */

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/useAuth.ts';

const API_URL = '/api';

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const { isAuthenticated, readOnly, catalogFetch } = useAuth();
  const [loading, setLoading] = useState(isAuthenticated && !readOnly);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!isAuthenticated || readOnly) return;
    const controller = new AbortController();
    const { signal } = controller;
    catalogFetch(`${API_URL}/users/me`, { signal }, true)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: Profile = await response.json();
        if (signal.aborted) return;
        setError(null);
        setProfile(data);
      })
      .catch(() => {
        if (!signal.aborted) setError('Could not load your profile.');
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [isAuthenticated, readOnly, catalogFetch, revision]);

  /**
   * Update the current user's profile
   *
   * @param {Object} updates - Fields to update
   * @returns {Object|null} Updated profile or null on error
   */
  const updateProfile = async (updates: Partial<ProfileFields>): Promise<Profile | null> => {
    setSaving(true);
    setError(null);

    try {
      const response = await catalogFetch(`${API_URL}/users/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      const data: Profile & { error?: string } = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update profile');
      }

      setProfile(data);
      return data;
    } catch (err) {
      console.error('Error updating profile:', err);
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const checkUsername = useCallback(async (username: string): Promise<boolean | null> => {
    try {
      const response = await fetch(`${API_URL}/users/check-username/${encodeURIComponent(username)}`);
      if (!response.ok) return null;
      const { available } = await response.json();
      return typeof available === 'boolean' ? available : null;
    } catch {
      return null;
    }
  }, []);

  function updateImage(image: string | null) {
    setProfile((current) => current && { ...current, image });
  }

  return {
    profile,
    loading,
    error,
    saving,
    updateProfile,
    updateImage,
    checkUsername,
    refetch: () => {
      setLoading(true);
      setRevision((value) => value + 1);
    },
  };
}
