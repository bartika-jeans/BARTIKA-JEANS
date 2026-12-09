/**
 * Which build is this tab running?
 *
 * Vercel gives every deployment an id. The page embeds the id it was rendered with, and a small
 * poll compares it with the id the server reports now. When they differ the tab is stale: a
 * server action from the old build no longer exists, which is what the till saw mid-sale.
 */
export function currentBuildId(): string {
  return (
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.NEXT_DEPLOYMENT_ID ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    "dev"
  );
}

/** The Next.js message for an action that the current deployment does not have. */
export function isStaleBuildError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /server action .* was not found on the server|failed to find server action/i.test(message);
}
