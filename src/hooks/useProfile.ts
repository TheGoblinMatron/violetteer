import type { Profile, ProfileFields, PublicProfile } from '../../shared/api.ts';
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

  /**
   * Fetch current user's profile
   */
  const fetchProfile = useCallback(async () => {
    if (!isAuthenticated || readOnly) return;
    // Bind private profile and claim status to the same session as Settings.
    return catalogFetch(`${API_URL}/users/me`, {}, true)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error('Failed to fetch profile');
        }

        const data: Profile = await response.json();
        setError(null);
        setProfile(data);
      })
      .catch((err) => {
        console.error('Error fetching profile:', err);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [isAuthenticated, readOnly, catalogFetch]);

  // Fetch profile when auth state changes
  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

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

  /**
   * Check if a username is available
   *
   * @param {string} username - Username to check
   * @returns {Object} { available: boolean, reason?: string }
   */
  const checkUsername = useCallback(
    async (username: string): Promise<{ available: boolean; reason?: string }> => {
      try {
        const response = await fetch(`${API_URL}/users/check-username/${username}`);
        return await response.json();
      } catch (err) {
        console.error('Error checking username:', err);
        return { available: false, reason: 'Error checking availability' };
      }
    },
    [],
  );

  /**
   * Fetch a public profile by username
   *
   * @param {string} username - Username to fetch
   * @returns {Object|null} Public profile or null if not found
   */
  const fetchPublicProfile = useCallback(async (username: string): Promise<PublicProfile | null> => {
    try {
      const response = await fetch(`${API_URL}/users/${username}`, {
        credentials: 'include', // Include auth to check if viewing own profile
      });

      if (!response.ok) {
        if (response.status === 404) {
          return null;
        }
        throw new Error('Failed to fetch profile');
      }

      return await response.json();
    } catch (err) {
      console.error('Error fetching public profile:', err);
      return null;
    }
  }, []);

  return {
    profile,
    loading,
    error,
    saving,
    updateProfile,
    checkUsername,
    fetchPublicProfile,
    refetch: () => {
      if (isAuthenticated) setLoading(true);
      return fetchProfile();
    },
  };
}
