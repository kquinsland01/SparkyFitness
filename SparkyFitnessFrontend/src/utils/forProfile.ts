/** Bind each request to the profile that started it, even after a switch in another tab. */
export const forProfile = (profileId: string): Record<string, string> =>
  profileId ? { 'x-on-behalf-of-user-id': profileId } : {};
