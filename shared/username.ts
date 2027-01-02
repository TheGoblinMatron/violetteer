// Empty usernames are handled separately when clearing an existing profile URL.
export function usernameError(username: string): string | undefined {
  if (!/^[a-z0-9_]+$/.test(username)) {
    return 'Username can only contain lowercase letters, numbers, and underscores';
  }
  if (username.length < 3 || username.length > 30) {
    return 'Username must be between 3 and 30 characters';
  }
}
