import React from 'react';
import { hasRole } from '../../utils/auth';

/**
 * Usage:
 *   <RoleGate roles={['admin', 'manager']}>
 *     <ProtectedComponent />
 *   </RoleGate>
 *
 * If the user does NOT have one of the listed roles, renders nothing.
 */
export default function RoleGate({ roles, children, fallback = null }) {
  if (!hasRole(roles)) {
    return fallback;
  }
  return children;
}
