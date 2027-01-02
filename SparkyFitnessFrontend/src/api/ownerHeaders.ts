import { forProfile } from '@/utils/forProfile';

export const ownerHeaders = (owner?: string) =>
  owner ? { headers: forProfile(owner) } : {};
