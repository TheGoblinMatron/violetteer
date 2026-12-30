-- Better Auth expects this nullable field even for password-only accounts.
ALTER TABLE "Account" ADD COLUMN "idToken" TEXT;
