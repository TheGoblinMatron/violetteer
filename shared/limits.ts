// Application policy. Keep this module dependency-free so the browser can use
// the same timing and size limits as the server. Enforcement stays server-side.
const minute = 60_000;
const hour = 60 * minute;
const MB = 1_000_000;
const MiB = 1024 * 1024;

export const rateLimits = {
  // Signed tester in hosted environments. Auth routes use IP locally.
  hosted: { limit: 600, windowMs: minute },
  sessionChecks: { limit: 60, windowMs: minute },
  passkeyLogin: { limit: 30, windowMs: minute },
  passkeyManagement: { limit: 30, windowMs: minute },
  auth: { limit: 100, windowMs: 15 * minute },
  failedSignIns: { account: 5, ip: 30, windowMs: 15 * minute },
  mail: { perKindPerRecipient: 3, recipientWindowMs: hour, total: 500, windowMs: 24 * hour, warning: 0.8 },
  writes: { free: 60, full: 120, windowMs: minute },
  reviews: { free: 10, full: 25, windowMs: 24 * hour },
  verificationEmail: { limit: 5, windowMs: 15 * minute },

  // Additional network limits across accounts.
  registrationsByIp: { limit: 10, windowMs: hour },
  uploadsByIp: { limit: 60, windowMs: minute },

  // Per account. Attempts include failures. Only successful submissions
  // consume the rolling database-backed allowance.
  firstClassClaims: { limit: 10, windowMs: 15 * minute },
  uploadAttempts: { free: 5, full: 15, windowMs: minute },
  photoSubmissions: { free: 25, full: 200, firstDay: 5, windowMs: 24 * hour },

  // Client pacing. Reserve 20% of the hosted budget for interactive requests.
  verificationCooldownMs: minute,
  thumbnailBudgetShare: 0.8,
  thumbnailMaxWaitMs: minute,
} as const;

export const thumbnailIntervalMs = Math.ceil(
  rateLimits.hosted.windowMs / (rateLimits.hosted.limit * rateLimits.thumbnailBudgetShare),
);

export function minutesLabel(ms: number) {
  return ms === minute ? 'one minute' : `${ms / minute} minutes`;
}

export const photoLimits = {
  free: { bytes: 100 * MB, photos: 500 },
  full: { bytes: 1000 * MB, photos: 5000 },
  archive: { bytes: 10_000 * MB, photos: 50_000 },
  processing: { active: 2, waiting: 4, retrySeconds: 5 },
  maxEdge: 1600,
  maxPixels: 50_000_000,
  uploadBytes: 5 * MiB,
  warning: 0.8,
  multipart: { files: 1, fields: 6, fieldSize: 4096 },
} as const;

export const uploadSizeMB = photoLimits.uploadBytes / MiB;
export const textLimits = { notes: 10_000, description: 2000, short: 500 } as const;

export const recordLimits = {
  free: { plants: 2500, collections: 100, memberships: 10000 },
  full: { plants: 25000, collections: 500, memberships: 100000 },
} as const;
