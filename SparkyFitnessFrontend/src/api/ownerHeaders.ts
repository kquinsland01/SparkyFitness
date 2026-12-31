/** Keep requests started from a particular profile bound to that profile. */
export const ownerHeader = (owner: string) => ({
  'x-on-behalf-of-user-id': owner,
});
export const ownerHeaders = (owner?: string) =>
  owner ? { headers: ownerHeader(owner) } : {};
