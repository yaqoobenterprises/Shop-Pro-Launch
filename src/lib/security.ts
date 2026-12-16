import { Permission, hasPermission } from './permissions';
import { UserProfile, UserRole } from '../types';

export interface SecurityPrincipal {
  id: string;
  organizationId: string;
  role: UserRole;
  fullName: string;
}

let activePrincipal: SecurityPrincipal | null = null;
let generation = 0;
const generations = new WeakMap<SecurityPrincipal, number>();
export const getSecurityGeneration = () => generation;

/** A renewed token does not change authorization; logout/re-entry does. */
export function isCurrentSecurityPrincipal(principal: SecurityPrincipal | null): boolean {
  return !!principal && !!activePrincipal && generations.get(principal) === generation &&
    principal.id === activePrincipal.id && principal.organizationId === activePrincipal.organizationId && principal.role === activePrincipal.role;
}

export function setSecurityPrincipal(profile: UserProfile | SecurityPrincipal | null): void {
  const next = profile ? {
    id: profile.id,
    organizationId: 'organization_id' in profile ? profile.organization_id : profile.organizationId,
    role: profile.role,
    fullName: 'full_name' in profile ? profile.full_name : profile.fullName,
  } : null;
  if (activePrincipal && next && activePrincipal.id === next.id &&
      activePrincipal.organizationId === next.organizationId && activePrincipal.role === next.role) {
    activePrincipal.fullName = next.fullName;
    return;
  }
  generation++;
  activePrincipal = next;
  if (next) generations.set(next, generation);
}

export function getSecurityPrincipal(): SecurityPrincipal | null {
  return activePrincipal;
}

export function requirePermission(organizationId: string, permission: Permission): SecurityPrincipal {
  const principal = activePrincipal;
  if (!principal || principal.organizationId !== organizationId) {
    throw new Error('Authentication required for this organization');
  }
  if (!hasPermission(principal.role, permission)) {
    throw new Error(`Permission denied: ${permission}`);
  }
  return principal;
}

export function requireOrganization(organizationId: string): SecurityPrincipal {
  const principal = activePrincipal;
  if (!principal || principal.organizationId !== organizationId) {
    throw new Error('Authentication required for this organization');
  }
  return principal;
}
