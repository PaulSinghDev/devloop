---
name: api-developer
description: API route development with consistent error handling, response shapes, and file organization. Covers withErrorHandler, ApiError, apiSuccess/apiCreated, requireAuth, validateBody, one-handler-per-file pattern, route.ts re-exporters, and Zod validation schemas.
---

# API Developer Guidelines

## Purpose

Enforce consistent patterns for Next.js API route handlers. Every API route must follow the conventions below for error handling, response shapes, authentication, validation, and file organization.

## When to Use This Skill

- Creating new API endpoints or handlers
- Modifying existing route handlers in `app/api/`
- Adding error handling or validation to API routes
- Working with files in `lib/api/`
- Reviewing API code for consistency

---

## Quick Start

### New Handler Checklist

Creating a new handler? Follow these steps:

1. Create `{method}.handler.ts` in the appropriate `app/api/` directory
2. Wrap with `withErrorHandler()`
3. Use `requireAuth()` for authenticated routes
4. Use `validateBody()` / `validateQuery()` for input validation
5. Return `apiSuccess()`, `apiCreated()`, or `apiNoContent()`
6. Throw `ApiError` for all error cases
7. Update `route.ts` to re-export the new handler

### New Endpoint Checklist

Adding a new endpoint (new URL path)?

1. Create the directory under `app/api/`
2. Create handler files: `get.handler.ts`, `post.handler.ts`, etc.
3. Create `route.ts` that re-exports all handlers
4. Create Zod schema in `lib/validations/{resource}.ts`

---

## Core Rules

1. **One file, one handler** — Each HTTP method gets its own `{method}.handler.ts` file (e.g., `get.handler.ts`, `post.handler.ts`). The `route.ts` file only re-exports handlers.

2. **Consistent response shape** — Always use `apiSuccess()`, `apiCreated()`, or `apiNoContent()` from `@/lib/api/response`. Never return raw `NextResponse.json()`.

3. **Always wrap with `withErrorHandler`** — Every exported handler must be wrapped with `withErrorHandler()`. This catches `ApiError` instances and converts unhandled exceptions to 500 responses.

4. **Throw `ApiError`, never return error responses** — Use `throw new ApiError(ApiErrorCode.XXX)` instead of returning `NextResponse.json({ error: ... })`.

5. **Use `requireAuth()`** — For authenticated routes, call `requireAuth()` from `@/lib/api/auth`. For optional-auth routes, use `getAuthenticatedUser()`. For public routes, omit both.

6. **Use `validateBody()` / `validateQuery()`** — Always validate request input with Zod schemas via `@/lib/api/validate`. Schemas live in `lib/validations/`.

---

## Handler Template

```typescript
// app/api/example/get.handler.ts
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiSuccess } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";
import { ApiError, ApiErrorCode } from "@/lib/api/errors";

// GET /api/example - Describe what this endpoint does
export const GET = withErrorHandler(async (request: NextRequest) => {
  const user = await requireAuth();

  // ... business logic ...

  return apiSuccess(data);
});
```

## Route Re-exporter Template

```typescript
// app/api/example/route.ts
export { GET } from "./get.handler";
export { POST } from "./post.handler";
```

---

## Imports Reference

| Utility                                    | Import Path                    |
| ------------------------------------------ | ------------------------------ |
| `apiSuccess`, `apiCreated`, `apiNoContent` | `@/lib/api/response`           |
| `ApiError`, `ApiErrorCode`                 | `@/lib/api/errors`             |
| `withErrorHandler`                         | `@/lib/api/with-error-handler` |
| `validateBody`, `validateQuery`            | `@/lib/api/validate`           |
| `requireAuth`, `getAuthenticatedUser`      | `@/lib/api/auth`               |
| `prisma`                                   | `@/lib/prisma`                 |

## ApiErrorCode Quick Reference

| Code                      | Status | When to Use                |
| ------------------------- | ------ | -------------------------- |
| `UNAUTHORIZED`            | 401    | No valid session           |
| `FORBIDDEN`               | 403    | User lacks permission      |
| `SESSION_EXPIRED`         | 401    | Token expired              |
| `VALIDATION_FAILED`       | 400    | Zod parse failure          |
| `INVALID_INPUT`           | 400    | Bad input format           |
| `MISSING_REQUIRED_FIELD`  | 400    | Required param absent      |
| `RESOURCE_NOT_FOUND`      | 404    | DB record not found        |
| `RESOURCE_ALREADY_EXISTS` | 409    | Unique constraint (P2002)  |
| `RESOURCE_CONFLICT`       | 409    | Concurrent edit conflict   |
| `OPERATION_NOT_ALLOWED`   | 403    | Business rule violation    |
| `RATE_LIMITED`            | 429    | Too many requests          |
| `CAPTCHA_FAILED`          | 400    | ALTCHA verification failed |
| `INTERNAL_ERROR`          | 500    | Unhandled exception        |
| `SERVICE_UNAVAILABLE`     | 503    | External service down      |
| `DATABASE_ERROR`          | 500    | Prisma/DB failure          |

---

## Directory Structure Convention

```
app/api/
  {resource}/
    route.ts              <-- re-exports only
    get.handler.ts        <-- GET handler
    post.handler.ts       <-- POST handler
  {resource}/[{resourceId}]/
    route.ts
    get.handler.ts
    patch.handler.ts
    delete.handler.ts
```

---

## Resource Navigation Guide

For detailed reference, see the resource files:

| Resource                                                 | What It Covers                                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [error-codes.md](./resources/error-codes.md)             | `ApiError` class, `ApiErrorOptions`, full error code table with statuses and messages, response JSON shapes                                      |
| [common-patterns.md](./resources/common-patterns.md)     | Permission checks, POST with validation, Prisma error wrapping, dynamic route params, query params, conditional PATCH, pagination, public routes |
| [handler-templates.md](./resources/handler-templates.md) | Copy-paste templates for GET list, GET single, POST, PATCH, DELETE, route.ts, Zod schema                                                         |

## API Utility Source Files

| File                            | Purpose                                               |
| ------------------------------- | ----------------------------------------------------- |
| `lib/api/errors.ts`             | `ApiError` class, `ApiErrorCode`, status/message maps |
| `lib/api/response.ts`           | `apiSuccess()`, `apiCreated()`, `apiNoContent()`      |
| `lib/api/with-error-handler.ts` | `withErrorHandler()` wrapper                          |
| `lib/api/validate.ts`           | `validateBody()`, `validateQuery()`                   |
| `lib/api/auth.ts`               | `requireAuth()`, `getAuthenticatedUser()`             |

---

## Consumer (Express) handlers — separate convention

Everything above applies to **Next.js API routes in `apps/web`**. The
consumer (`apps/consumer`) is a plain Express service on Cloud Run with its
own conventions — do not import `@/lib/api/*` there.

| Concern          | Web (Next.js)                              | Consumer (Express)                                                                                                                        |
| ---------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Handler location | `apps/web/app/api/.../{method}.handler.ts` | `apps/consumer/src/handlers/{name}-handler.ts`                                                                                            |
| Auth             | `requireAuth()`                            | Cloud Run IAM (Cloud Tasks OIDC for `/tasks`, Pub/Sub push for webhooks)                                                                  |
| Error wrapping   | `withErrorHandler()`                       | Per-route `try { ... } catch` in `apps/consumer/src/index.ts`; throw `TerminalTaskError` (`src/lib/errors.ts`) for non-retryable failures |
| Validation       | `validateBody()` (Zod)                     | Zod schemas inline in `index.ts` or inside the handler (e.g. Pub/Sub envelope decoding)                                                   |
| Response         | `apiSuccess()` etc.                        | `res.status(...).json(...)`                                                                                                               |

Two distinct consumer-handler shapes exist:

1. **Cloud Task handlers** (`{name}-handler.ts`) — receive an already-typed
   payload from the dispatcher in `index.ts`. The dispatcher does the Zod
   parse, the handler does the work and throws on failure.
2. **Webhook handlers** (`{name}-webhook-handler.ts`) — own their own
   envelope validation (the Pub/Sub push body, the GCS object payload, etc.).
   Each new webhook gets its own `app.post("/webhooks/{name}", ...)` route in
   `index.ts`. Cloud Run IAM is the only auth — no app-level secret check.

Reference: `apps/consumer/src/handlers/nielsen-webhook-handler.ts`.

## Related Skills

- **frontend-dev-guidelines** — React/TypeScript component patterns, salient-ui, Tailwind CSS
- **test-driven-development** — Writing tests for API handlers
