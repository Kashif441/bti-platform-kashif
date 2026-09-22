import React from 'react';
import { hasRole } from '../../utils/auth';

/**
 * RoleGate Component
 * Usage:
 *   <RoleGate roles={['admin', 'manager']}>
 *     <ProtectedComponent />
 *   </RoleGate>
 *
 * If the user does NOT have one of the listed roles, renders fallback (null by default).
 */
export default function RoleGate({ roles, children, fallback = null }) {
  if (!hasRole(roles)) {
    return fallback;
  }
  return children;
}
