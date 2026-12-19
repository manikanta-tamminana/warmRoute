export interface ErrorDetail {
  field: string;
  issue: string;
}

/** An error that maps directly to an HTTP response using the contract's error envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: ErrorDetail[]) =>
  new ApiError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'Missing or invalid credentials');
export const forbidden = (message = 'Not allowed') => new ApiError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Resource') => new ApiError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, message: string) => new ApiError(409, code, message);
export const unavailable = () =>
  new ApiError(503, 'TEMPORARILY_UNAVAILABLE', 'Please retry shortly');
