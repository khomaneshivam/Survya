import { AppError } from "./AppError.js";

/**
 * Wraps async Express route handlers / middlewares so rejections automatically flow to next(err).
 */
export function asyncHandler(fn) {
  return function wrappedAsyncHandler(req, res, next) {
    return Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Centralized Express error-handling middleware.
 */
export function errorMiddleware(err, req, res, _next) {
  if (res.headersSent) return undefined;

  if (err && (err.isCors || err.status === 403 || err.statusCode === 403 || err.message === "Origin not allowed")) {
    return res.status(403).json({ success: false, message: "Origin not allowed" });
  }

  const statusCode = Number(err?.statusCode || err?.status || 500);
  const isProd = process.env.NODE_ENV === "production";

  if (statusCode >= 500) {
    console.error(`[Error ${req?.method || ""} ${req?.originalUrl || ""}]`, err?.message || err);
  }

  const payload = {
    success: false,
    message: isProd && statusCode >= 500 ? "Internal server error" : (err?.message || "Internal server error")
  };
  if (err?.code) payload.code = err.code;
  if (err?.fieldErrors) payload.fieldErrors = err.fieldErrors;
  if (err instanceof AppError && err.details) payload.details = err.details;

  return res.status(statusCode).json(payload);
}
