import { Router } from "express";
import { decideQuote, getAuditTrail, getQuote, listQuotes, summarize } from "../../services/approvals";
import type { ApiDeps } from "../../types/approval";
import type { Approver } from "../../types/reporting";

/** HTTP only: read the request, call the service, send the response. Errors go to the app's error handler. */
export function quotesRouter(deps: ApiDeps): Router {
  const router = Router();

  router.get("/", (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    res.json({ quotes: listQuotes(deps, status) });
  });

  router.get("/:quoteId", (req, res) => {
    res.json(getQuote(deps, req.params.quoteId));
  });

  router.get("/:quoteId/audit-log", (req, res) => {
    res.json({ entries: getAuditTrail(deps, req.params.quoteId) });
  });

  router.post("/:quoteId/approvals", (req, res) => {
    const quote = decideQuote(deps, req.params.quoteId, res.locals.user as Approver, req.body);
    res.status(201).json(summarize(quote));
  });

  // Stub: editing a quote is not built.
  router.patch("/:quoteId", (_req, res) => {
    res.status(501).json({
      error: "not_implemented",
      message:
        "Editing a quote is stubbed. An edit would reprice the quote, re-check stock, re-route it with the " +
        "current rules, send it back to pending_specialist and audit the before/after of every edited field.",
    });
  });

  return router;
}
