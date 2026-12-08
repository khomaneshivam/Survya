/**
 * Standardized domain & HTTP application error for Express controllers and services.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, code = null, details = null) {
    super(message || "Internal server error");
    this.name = "AppError";
    this.statusCode = Number(statusCode) || 500;
    this.code = code || undefined;
    if (details !== null && details !== undefined) {
      this.details = details;
    }
    Error.captureStackTrace?.(this, AppError);
  }
}

export default AppError;
