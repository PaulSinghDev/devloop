# Access Control Functions

Complete reference for all server-side authentication and authorization functions exported from `@journey-further/salient-auth/lib`. These functions are designed for use in **Server Components, Route Handlers, and Server Actions only** — never use them on the client.

---

## Table of Contents

- [auth](#auth)
- [cachedAuth](#cachedauth)
- [checkAuth](#checkauth)
- [checkAppAccess](#checkappaccessappid)
- [checkClientAccess](#checkclientaccessclientids)
- [checkScopedAccess](#checkscopedaccessallowedscopes-app)
- [checkUserAccess](#checkuseraccessuserid)
- [authPrismaClient](#authprismaclient)
- [isInternalUser](#isinternaluser)
- [isInternalUserEmail](#isinternaluseremail)

---

## auth

Retrieves the current server-side NextAuth session.

```typescript
import { auth } from "@journey-further/salient-auth/lib";

const session = await auth();
// Returns: Session | null
```

**Usage contexts:** Server Components, Route Handlers, Server Actions, `getServerSideProps`

**Returns:** The full NextAuth `Session` object with enriched `user` field, or `null` if not authenticated.

```typescript
// Session.user contains:
{
  id: string;
  email: string;
  name: string;
  scope: UserScope;        // "SUPER_ADMIN" | "ADMIN" | "USER" | "CLIENT"
  image?: string;           // Image ID (not URL)
  team?: string;
  createdAt: Date;
  updatedAt: Date;
  isInternal: boolean;
  isActive: boolean;
  clients: string[];        // Client IDs
  accounts: string[];       // ClientAccount IDs
  apps: string[];           // App URLs
}
```

Source: `src/lib/auth.ts`

---

## cachedAuth

React `cache()`-wrapped version of `auth()`. Deduplicates session fetches within a single request lifecycle.

```typescript
import { cachedAuth } from "@journey-further/salient-auth/lib";

const session = await cachedAuth();
// Returns: Session | null (memoized per request)
```

**When to use:** When multiple Server Components in the same request need the session. Using `cachedAuth` avoids redundant database queries.

Source: `src/lib/cached-auth.ts`

---

## checkAuth

Validates authentication and optionally checks scope hierarchy. **Throws** if validation fails.

```typescript
import { checkAuth } from "@journey-further/salient-auth/lib";

// Just check authentication (any scope)
await checkAuth();

// Check authentication + minimum scope
await checkAuth("ADMIN");
// Throws if user scope < ADMIN
```

**Parameters:**

- `scope?: UserScope` — Optional minimum scope. Uses the **Prisma `UserScope` enum**: `"CLIENT"`, `"USER"`, `"ADMIN"`, `"SUPER_ADMIN"`

**Scope hierarchy (numeric):**
| Scope | Level |
|---|---|
| `CLIENT` | 1 |
| `USER` | 2 |
| `ADMIN` | 3 |
| `SUPER_ADMIN` | 4 |

Passing `"ADMIN"` means the user needs scope level >= 3 (i.e., ADMIN or SUPER_ADMIN).

**Returns:** `true` if authenticated and scope check passes

**Throws:** Error with `AUTH_ERROR_MAP.unauthenticated` message if session is invalid or scope insufficient

Source: `src/lib/check-auth.ts`

---

## checkAppAccess(appId)

Checks if the authenticated user can access a specific application.

```typescript
import { checkAppAccess } from "@journey-further/salient-auth/lib";

const result = await checkAppAccess("SEARCH_EXCELLENCE");
// Returns: { hasAccess: boolean, ...user } | null
```

**Parameters:**

- `appId: string` — The application ID (from `KnownApplications.id` in the database)

**Logic:**

1. Get session via `auth()`
2. If no session → return `null`
3. If user `isInternal` is true OR email domain is internal → `{ hasAccess: true }`
4. Otherwise, query `UserToClient` relations where the client has the app in its `apps[]`
5. If found → `{ hasAccess: true }`, else `{ hasAccess: false }`

**Internal users bypass:** Internal staff automatically have access to all apps.

Source: `src/lib/check-app-access.ts`

---

## checkClientAccess(clientIds)

Checks if the authenticated user can access specific client records. Uses all-or-nothing logic.

```typescript
import { checkClientAccess } from "@journey-further/salient-auth/lib";

const result = await checkClientAccess(["client-id-1", "client-id-2"]);
// Returns: { hasAccess: boolean, ...user } | null
```

**Parameters:**

- `clientIds: string[]` — Array of client IDs to check access for

**Logic:**

1. Get session via `auth()`
2. If no session → return `null`
3. If user is internal (isInternal or scope is ADMIN/SUPER_ADMIN/USER) → `{ hasAccess: true }`
4. If scope is `CLIENT` → check that ALL requested `clientIds` exist in user's `UserToClient` relations
5. ALL must match → `{ hasAccess: true }`, any missing → `{ hasAccess: false }`

**Important:** This is an **all-or-nothing** check. If the user has access to 2 of 3 requested clients, access is denied.

Source: `src/lib/check-client-access.ts`

---

## checkScopedAccess(allowedScopes, app)

Combined scope + app access check. Verifies the user has one of the allowed scopes AND access to a specific app.

```typescript
import { checkScopedAccess } from "@journey-further/salient-auth/lib";

const result = await checkScopedAccess(["ADMIN", "USER"], "TOUCHPOINT_OPTIMISER");
// Returns: { hasAccess: boolean, ...user } | null
```

**Parameters:**

- `allowedScopes: UserScope[]` — Array of allowed scopes (uses **Prisma `UserScope` enum**, NOT `AuthScope`)
- `app: string` — Application ID to validate access

**Logic:**

1. Get session via `auth()`
2. If no session → return `null`
3. Check if user's `scope` is in `allowedScopes`
4. Query `UserToClient` relations where client has the app
5. Both must pass → `{ hasAccess: true }`

**Common mistake:** Do NOT pass `AuthScope` values (like `"INTERNAL"`, `"OWN_DATA"`). Use `UserScope` values: `"SUPER_ADMIN"`, `"ADMIN"`, `"USER"`, `"CLIENT"`.

Source: `src/lib/check-scoped-access.ts`

---

## checkUserAccess(userId)

Checks if the authenticated user can access another user's resources.

```typescript
import { checkUserAccess } from "@journey-further/salient-auth/lib";

const result = await checkUserAccess("target-user-id");
// Returns: { hasAccess: boolean, ...user } | null
```

**Parameters:**

- `userId: string` — The target user's ID

**Logic:**

1. Get session via `auth()`
2. If no session → return `null`
3. If user scope is `ADMIN` or `SUPER_ADMIN` → `{ hasAccess: true }` (full access)
4. Otherwise → `userId` must match the authenticated user's own `id`
5. Match → `{ hasAccess: true }`, no match → `{ hasAccess: false }`

**Use case:** Protecting user profile endpoints where users can only view/edit their own data unless they're admins.

Source: `src/lib/check-user-access.ts`

---

## authPrismaClient

Direct access to the Prisma client connected to the shared auth database. Use for custom queries not covered by the provided check functions.

```typescript
import { authPrismaClient } from "@journey-further/salient-auth/lib";
// or
import { authPrismaClient } from "@journey-further/salient-auth/client";

const user = await authPrismaClient.user.findFirst({
  where: { email: "user@example.com" },
  select: { id: true, scope: true, clients: true },
});
```

**Singleton pattern:** Uses a global instance in non-production environments to prevent duplicate connections during hot-reload.

**Connection:** Uses `AUTH_DB_URL` environment variable.

**Available models:** `user`, `account`, `session`, `client`, `clientAccount`, `userToClient`, `userToClientAccount`, `knownApplications`, `image`, `brandTheme`, `verificationRequest`, `verificationToken`, `invitation`

Source: `src/lib/client.ts`

---

## isInternalUser

Async function that checks if the current session user is internal.

```typescript
import { isInternalUser } from "@journey-further/salient-auth/utils";

const internal = await isInternalUser(session);
// Returns: boolean
```

**Logic:** Returns `true` if:

- User scope is `ADMIN`, `SUPER_ADMIN`, or `USER`, OR
- User's email domain is internal (via `isInternalUserEmail`)

Source: `src/lib/is-internal-user.ts`

---

## isInternalUserEmail

Synchronous check of whether an email domain is internal.

```typescript
import { isInternalUserEmail } from "@journey-further/salient-auth/utils";

const internal = isInternalUserEmail("user@journeyfurther.com");
// Returns: boolean
```

**Logic:** Checks email domain against `INTERNAL_USER_DOMAINS` environment variable (comma-separated list).

**Note:** This function uses `INTERNAL_USER_DOMAINS` env var, but the signIn callback in `next-auth.config.ts` hardcodes `@journeyfurther.com` for auto-creation. These are independent checks.

Source: `src/lib/is-internal-user-email.ts`

---

## Return Type Pattern

All `check*Access` functions follow the same return pattern:

```typescript
// Success: Returns user data with hasAccess flag
{
  hasAccess: boolean;
  id: string;
  email: string;
  name: string;
  scope: UserScope;
  isInternal: boolean;
  isActive: boolean;
  clients: string[];
  accounts: string[];
  apps: string[];
  // ... other session.user fields
}

// No session: Returns null
null
```

### Usage Pattern

```typescript
import { checkAppAccess } from "@journey-further/salient-auth/lib";

export async function GET() {
  const access = await checkAppAccess("MY_APP");

  if (!access) {
    return Response.json({ error: "Unauthenticated" }, { status: 401 });
  }

  if (!access.hasAccess) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // Proceed with authorized logic
  // access.id, access.email, etc. are available
}
```

### Error Classes

Functions in the models module (`models/user`, `models/client`) throw custom errors:

```typescript
import { UserAccessError } from "@journey-further/salient-auth/models/user";
import { ClientAccessError } from "@journey-further/salient-auth/models/client";
import { GenericAuthError } from "@journey-further/salient-auth/utils";
```

These extend `Error` with an optional `cause` field containing validation error details.
