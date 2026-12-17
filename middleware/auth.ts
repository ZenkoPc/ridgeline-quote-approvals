import type { RequestHandler } from "express";
import { findUser } from "../services/users";
import type { Approver } from "../types/reporting";

/** Authentication stub: every /v1 request must carry a known user id in the x-user-id header. */
export function authenticate(approvers: Approver[]): RequestHandler {
  return (req, res, next) => {
    const userId = req.header("x-user-id");
    if (!userId) {
      res.status(401).json({ error: "unauthenticated", message: "x-user-id header is required" });
      return;
    }
    const user = findUser(approvers, userId);
    if (!user) {
      res.status(401).json({ error: "unauthenticated", message: `unknown user ${userId}` });
      return;
    }
    res.locals.user = user;
    next();
  };
}
