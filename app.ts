import express, { type ErrorRequestHandler, type Express } from "express";
import { authenticate } from "./middleware/auth";
import { quotesRouter } from "./routes/v1/quotes";
import { ApprovalError } from "./services/approvals";
import type { ApiDeps, ApprovalErrorCode } from "./types/approval";

const HTTP_STATUS: Record<ApprovalErrorCode, number> = {
  invalid_request: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
};

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApprovalError) {
    res.status(HTTP_STATUS[err.code]).json({ error: err.code, message: err.message });
    return;
  }
  // e.g. a malformed JSON body (400 from express.json); anything else is unexpected.
  const status = typeof err?.status === "number" && err.status < 500 ? err.status : 500;
  res.status(status).json(
    status === 500
      ? { error: "internal_error", message: "unexpected error" }
      : { error: "invalid_request", message: err.message },
  );
};

/** The Express app without `listen`, so tests can call it directly. server.ts starts it. */
export function createApp(deps: ApiDeps): Express {
  const app = express();
  app.use(express.json());
  app.use("/v1", authenticate(deps.db.approvers));
  app.use("/v1/quotes", quotesRouter(deps));
  app.use(errorHandler);
  return app;
}
