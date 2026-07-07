# Middleware Reference

Complete API reference for the `@journey-further/salient-auth/middleware` module. All types and function signatures are sourced from `src/middleware/types.ts`, `src/middleware/create-auth-middleware.ts`, `src/middleware/compose-middleware.ts`, and `src/middleware/with-paths.ts`.

---

## Table of Contents

- [createAuthMiddleware](#createauthmiddleware)
- [MiddlewareConfig](#middlewareconfig)
- [AuthScope Enum](#authscope-enum)
- [AuthAction Enum](#authaction-enum)
- [ProtectedPathConfig](#protectedpathconfig)
- [Path Pattern Matching](#path-pattern-matching)
- [composeMiddleware](#composemiddleware)
- [withPaths](#withpaths)
- [matchPath](#matchpath)
- [getAuthCookies](#getauthcookies)
- [Scope Mapping](#scope-mapping)
- [Session Validation Flow](#session-validation-flow)

---

## createAuthMiddleware

Factory function that creates a Next.js middleware function with authentication and authorization.

```typescript
import { createAuthMiddleware } from "@journey-further/salient-auth/middleware";

const authMiddleware = createAuthMiddleware(config?: MiddlewareConfig);
// Returns: MiddlewareFunction
```

Source: `src/middleware/create-auth-middleware.ts`

---

## MiddlewareConfig

```typescript
type MiddlewareConfig = {
  /** Paths that require authentication and/or authorization */
  protectedPaths?: (string | ProtectedPathConfig)[];

  /** Paths that are always public (bypass all auth checks) */
  publicPaths?: string[];

  /** If true, paths not matching any pattern require authentication. Default: false */
  defaultProtected?: boolean;

  /** Custom function for complex path matching logic */
  customMatcher?: (pathname: string) => boolean;

  /** Redirect URL for authentication failures. Default: "/api/auth/signin" */
  signInPage?: string;

  /** Redirect URL for authorization failures. Default: "/auth-error" */
  authErrorPage?: string;
};
```

Source: `src/middleware/types.ts`

---

## AuthScope Enum

Middleware-level authorization scopes. These are **different** from the Prisma `UserScope` enum.

```typescript
import { AuthScope } from "@journey-further/salient-auth/middleware";

enum AuthScope {
  ADMIN = "ADMIN", // Full access (SUPER_ADMIN or ADMIN users)
  INTERNAL = "INTERNAL", // Internal staff (USER scope + isInternal=true)
  OWN_DATA = "OWN_DATA", // Own resources only (CLIENT scope users)
  OWN_DATA_INTERNAL = "OWN_DATA_INTERNAL", // Internal user, own data restriction
  OWN_DATA_EXTERNAL = "OWN_DATA_EXTERNAL", // External user, own data restriction
}
```

Source: `src/middleware/types.ts`

### Scope Hierarchy (Middleware)

`ADMIN` has access to everything. `INTERNAL` has access to internal-scoped resources. `OWN_DATA` variants require the resource ID to match the authenticated user's ID or client IDs.

---

## AuthAction Enum

HTTP method-based action permissions.

```typescript
import { AuthAction } from "@journey-further/salient-auth/middleware";

enum AuthAction {
  CREATE = "CREATE", // Maps to HTTP POST
  READ = "READ", // Maps to HTTP GET
  UPDATE = "UPDATE", // Maps to HTTP PUT, PATCH
  DELETE = "DELETE", // Maps to HTTP DELETE
  ALL = "ALL", // Allows all HTTP methods
}
```

Source: `src/middleware/types.ts`

### HTTP Method to Action Mapping

| HTTP Method | AuthAction |
| ----------- | ---------- |
| `GET`       | `READ`     |
| `POST`      | `CREATE`   |
| `PUT`       | `UPDATE`   |
| `PATCH`     | `UPDATE`   |
| `DELETE`    | `DELETE`   |

If `allowedActions` is omitted from a `ProtectedPathConfig`, all methods are allowed.

---

## ProtectedPathConfig

Tuple format for scope-protected paths.

```typescript
type ProtectedPathConfig =
  | [AuthScope, string] // Scope + path pattern
  | [AuthScope, string, AuthAction[]]; // Scope + path pattern + allowed actions
```

### Examples

```typescript
protectedPaths: [
  // String: any authenticated user can access
  "/dashboard",

  // Tuple: ADMIN scope required, all methods allowed
  [AuthScope.ADMIN, "/api/admin/*"],

  // Tuple with actions: OWN_DATA scope, only GET and PATCH allowed
  [AuthScope.OWN_DATA, "/api/users/:id/*", [AuthAction.READ, AuthAction.UPDATE]],

  // Tuple: INTERNAL scope, all methods
  [AuthScope.INTERNAL, "/api/reports/*", [AuthAction.ALL]],
];
```

### Path Ordering (CRITICAL)

`protectedPaths` uses `.find()` which returns the **first match**. Order from most specific to least specific:

```typescript
// CORRECT: Specific paths first
protectedPaths: [
  [AuthScope.ADMIN, "/api/users/:id/admin/*"], // Most specific
  [AuthScope.OWN_DATA, "/api/users/:id/*"], // Less specific
  [AuthScope.INTERNAL, "/api/*"], // Least specific
];

// WRONG: Generic path catches everything
protectedPaths: [
  [AuthScope.INTERNAL, "/api/*"], // Catches all /api paths!
  [AuthScope.ADMIN, "/api/users/:id/admin/*"], // Never reached
  [AuthScope.OWN_DATA, "/api/users/:id/*"], // Never reached
];
```

---

## Path Pattern Matching

The `matchPath` function supports multiple pattern types:

### Exact Match

```typescript
matchPath("/dashboard", "/dashboard"); // true
matchPath("/dashboard/", "/dashboard"); // false (no trailing slash normalization)
```

### Wildcard

```typescript
matchPath("/api/users/123", "/api/users/*"); // true
matchPath("/api/users/123/posts", "/api/users/*"); // true (matches rest of path)
```

### Dynamic Parameters (Next.js style)

```typescript
matchPath("/users/abc123", "/users/[id]"); // true
matchPath("/users/abc123/posts/456", "/users/[id]/posts/[postId]"); // true
```

### Dynamic Parameters (Express style)

```typescript
matchPath("/users/abc123", "/users/:id"); // true
matchPath("/users/abc123/posts/456", "/users/:id/posts/:postId"); // true
```

### RegExp

```typescript
matchPath("/api/v2/data", /^\/api\/v[0-9]+\//); // true
```

Source: `src/middleware/match-path.ts`

---

## composeMiddleware

Combines multiple middleware functions into a single middleware. Uses **rest parameters** (not an array).

```typescript
import { composeMiddleware } from "@journey-further/salient-auth/middleware";

// CORRECT: Rest parameters
const middleware = composeMiddleware(mw1, mw2, mw3);

// WRONG: Do NOT pass an array
const middleware = composeMiddleware([mw1, mw2]); // TypeError!
```

**Chain-breaking behavior:** If any middleware returns a redirect (has `location` header) or a non-OK response, the chain stops and that response is returned immediately.

```typescript
function composeMiddleware(...middlewares: MiddlewareFunction[]) {
  return async function middleware(req: NextRequest, event: NextFetchEvent) {
    let response: NextResponse | null = null;
    for (const middleware of middlewares) {
      response = await middleware(req, response, event);
      if (response.headers.get("location") || !response.ok) {
        return response; // Break chain on redirect or error
      }
    }
    return response || NextResponse.next();
  };
}
```

Source: `src/middleware/compose-middleware.ts`

---

## withPaths

Wraps a middleware function to only execute on matching paths.

```typescript
import { withPaths } from "@journey-further/salient-auth/middleware";

const scopedMiddleware = withPaths(middleware, {
  paths?: PathPattern[];       // Only run if path matches one of these
  excludePaths?: PathPattern[]; // Skip if path matches one of these (checked first)
});
```

**Evaluation order:**

1. If path matches `excludePaths` → skip middleware, pass through
2. If `paths` defined and path does NOT match → skip middleware, pass through
3. Otherwise → run the middleware

### Canonical Pattern

The canonical usage pattern (from the example app) wraps `createAuthMiddleware` inside `withPaths`, then passes to `composeMiddleware`:

```typescript
export const middleware = composeMiddleware(
  withPaths(
    createAuthMiddleware({
      protectedPaths: [[AuthScope.INTERNAL, "/protected/*"]],
      publicPaths: ["/", "/login"],
      defaultProtected: false,
    }),
    {
      excludePaths: ["/api/auth/*", "/login", "/"],
      paths: ["/protected/*"],
    }
  )
);
```

Source: `src/middleware/with-paths.ts`

---

## matchPath

Standalone path matching utility.

```typescript
import { matchPath } from "@journey-further/salient-auth/middleware";

matchPath(pathname: string, pattern: string | RegExp): boolean;
```

Useful for custom middleware logic outside of `createAuthMiddleware`.

Source: `src/middleware/match-path.ts`

---

## getAuthCookies

Extracts NextAuth session and CSRF cookies from a request.

```typescript
import { getAuthCookies } from "@journey-further/salient-auth/middleware";

const { csrf, session, useSecure } = getAuthCookies(req);
// csrf: string | undefined
// session: string | undefined
// useSecure: boolean (true if __Secure- prefixed cookies are present)
```

**Note:** `getAuthCookies` is exported from `create-auth-middleware.ts`, accessible via the middleware module.

Source: `src/middleware/create-auth-middleware.ts`

---

## Scope Mapping

The middleware maps Prisma `UserScope` values to `AuthScope` values via `mapUserScopeToAuthScope`:

| UserScope (Prisma) | isInternal | AuthScope (Middleware) |
| ------------------ | ---------- | ---------------------- |
| `SUPER_ADMIN`      | any        | `ADMIN`                |
| `ADMIN`            | any        | `ADMIN`                |
| `USER`             | `true`     | `INTERNAL`             |
| `USER`             | `false`    | (depends on context)   |
| `CLIENT`           | any        | `OWN_DATA`             |

**Important:** `checkScopedAccess()` in the lib module uses `UserScope` (Prisma enum), NOT `AuthScope`. The middleware enum is only for middleware configuration.

Source: `src/middleware/map-user-scope-to-auth-scope.ts`

---

## Session Validation Flow

When a request hits a protected route, the middleware validates in this order:

### Phase 1: `authorized` callback

1. Fetch `/api/auth/session` with forwarded cookies
2. No session → `UNAUTHENTICATED`
3. Session expired → `UNAUTHENTICATED`
4. Path starts with `/apps/` AND user not internal AND app URL not in `user.apps[]` → `no_access_app`
5. All checks pass → proceed to Phase 2

### Phase 2: Main middleware function

1. Path in `publicPaths` → allow (NextResponse.next())
2. Find matching `protectedPaths` entry (first match wins)
3. No match AND `defaultProtected=false` → allow
4. Fetch session from `/api/auth/session`
5. `user.isActive === false` → redirect to `authErrorPage?error=inactive_user`
6. Match is a string → allow (auth-only, no scope check)
7. Match is a tuple → extract `[scope, pattern, actions]`
8. Check scope via `hasRequiredScope()`
9. Check action via `hasRequiredAction()`
10. Either fails → redirect to `authErrorPage` with error param

### OWN_DATA Resource Extraction

For `OWN_DATA` scope, the middleware extracts resource IDs from the URL:

```typescript
// Pattern: /api/users/:id/profile
// URL:     /api/users/abc123/profile
// Extracts: { id: "abc123" } for "users" resource

// Pattern: /api/clients/:id/data
// URL:     /api/clients/xyz789/data
// Extracts: { id: "xyz789" } for "clients" resource
```

The extracted ID is compared against `user.id` (for users) or `user.clients[]` (for clients). If the ID matches, access is granted. The special value `"me"` is also supported as a self-reference.

Source: `src/middleware/extract-resource-id.ts`, `src/middleware/has-required-scope.ts`
