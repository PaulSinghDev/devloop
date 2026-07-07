# API Error Handling Reference

> Source: `lib/api/errors.ts`

## ApiError Class

All API errors are thrown as `ApiError` instances. The `withErrorHandler` wrapper catches them and returns the correct HTTP response.

```typescript
import { ApiError, ApiErrorCode } from "@/lib/api/errors";

// Basic usage — uses default message from ERROR_MESSAGE_MAP
throw new ApiError(ApiErrorCode.RESOURCE_NOT_FOUND);

// Custom message
throw new ApiError(ApiErrorCode.RESOURCE_NOT_FOUND, {
  message: "Trip not found",
});

// With details (sent to client)
throw new ApiError(ApiErrorCode.VALIDATION_FAILED, {
  details: result.error.issues,
  payload: body,
});

// With logMessage (server-only, never sent to client)
throw new ApiError(ApiErrorCode.INTERNAL_ERROR, {
  logMessage: "ALTCHA_HMAC_KEY is not configured",
});

// With cause (for error chaining)
throw new ApiError(ApiErrorCode.DATABASE_ERROR, {
  cause: originalError,
});
```

### Constructor

```typescript
constructor(code: ApiErrorCode, options?: ApiErrorOptions)
```

### ApiErrorOptions Interface

```typescript
interface ApiErrorOptions {
  message?: string; // Override default user-facing message
  details?: unknown; // Structured error details (sent to client)
  payload?: unknown; // Original input that caused the error (sent to client)
  logMessage?: string; // Server-only context for logging — NEVER sent to client
  cause?: unknown; // Original error for error chaining
}
```

### Instance Properties

| Property     | Type           | Description                           |
| ------------ | -------------- | ------------------------------------- |
| `code`       | `ApiErrorCode` | The error code constant               |
| `statusCode` | `number`       | HTTP status (from `ERROR_STATUS_MAP`) |
| `message`    | `string`       | User-facing message                   |
| `details`    | `unknown`      | Structured details (optional)         |
| `payload`    | `unknown`      | Original input (optional)             |
| `logMessage` | `string`       | Server-only log context (optional)    |

### `toJSON()` — Client Response Shape

```json
{
  "success": false,
  "error": {
    "code": "RESOURCE_NOT_FOUND",
    "message": "Trip not found",
    "details": "...(if provided)",
    "payload": "...(if provided)"
  }
}
```

`logMessage` is **never** included in the JSON response.

## Error Codes Reference

### Auth Errors

| Code              | Status | Default Message                                   | When to Use                             |
| ----------------- | ------ | ------------------------------------------------- | --------------------------------------- |
| `UNAUTHORIZED`    | 401    | Authentication required                           | No valid session / not logged in        |
| `FORBIDDEN`       | 403    | You do not have permission to perform this action | User lacks permission for this resource |
| `SESSION_EXPIRED` | 401    | Your session has expired, please sign in again    | Token expired                           |

### Validation Errors

| Code                     | Status | Default Message               | When to Use                                                           |
| ------------------------ | ------ | ----------------------------- | --------------------------------------------------------------------- |
| `VALIDATION_FAILED`      | 400    | Validation failed             | Zod schema parse failure (usually via `validateBody`/`validateQuery`) |
| `INVALID_INPUT`          | 400    | The provided input is invalid | Bad input format (e.g., invalid JSON body)                            |
| `MISSING_REQUIRED_FIELD` | 400    | A required field is missing   | Required parameter absent                                             |

### Resource Errors

| Code                      | Status | Default Message                            | When to Use                                |
| ------------------------- | ------ | ------------------------------------------ | ------------------------------------------ |
| `RESOURCE_NOT_FOUND`      | 404    | The requested resource was not found       | DB record not found                        |
| `RESOURCE_ALREADY_EXISTS` | 409    | This resource already exists               | Unique constraint violation (Prisma P2002) |
| `RESOURCE_CONFLICT`       | 409    | A conflict occurred with the current state | Concurrent edit conflict                   |

### Business Logic Errors

| Code                    | Status | Default Message                           | When to Use                |
| ----------------------- | ------ | ----------------------------------------- | -------------------------- |
| `OPERATION_NOT_ALLOWED` | 403    | This operation is not allowed             | Business rule violation    |
| `RATE_LIMITED`          | 429    | Too many requests, please try again later | Rate limit exceeded        |
| `CAPTCHA_FAILED`        | 400    | Captcha verification failed               | ALTCHA verification failed |

### Server Errors

| Code                  | Status | Default Message                    | When to Use                                                    |
| --------------------- | ------ | ---------------------------------- | -------------------------------------------------------------- |
| `INTERNAL_ERROR`      | 500    | An unexpected error occurred       | Unhandled exception (also used by `withErrorHandler` fallback) |
| `SERVICE_UNAVAILABLE` | 503    | Service is temporarily unavailable | External service down                                          |
| `DATABASE_ERROR`      | 500    | An unexpected error occurred       | Prisma/DB failure                                              |

## Success Response Shape

For reference, successful responses use this shape (from `apiSuccess`):

```json
{
  "success": true,
  "data": { ... }
}
```
