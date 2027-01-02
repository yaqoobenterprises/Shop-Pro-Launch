/** Where a person's unfinished entry forms are kept on this device, per business. */
export const draftsKey = (userId: string, orgId = "") => `v2-drafts:${userId}:${orgId}`;
/** Removing a person's data from this device takes their unfinished forms along. */
export function deleteDrafts(userId: string) {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(draftsKey(userId))) localStorage.removeItem(key);
  } catch {
    /* Storage is blocked: nothing was kept. */
  }
}
