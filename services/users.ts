import type { Approver } from "../types/reporting";

/**
 * Login stub: the caller says who they are in the x-user-id header and we look them up in
 * approvers.csv. Production would verify an SSO token (e.g. OIDC) and read roles from the IdP.
 */
export function findUser(approvers: Approver[], userId: string): Approver | undefined {
  return approvers.find((a) => a.approver_id === userId);
}
