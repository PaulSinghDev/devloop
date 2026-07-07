# Authentication Flow

Detailed explanation of how the `@journey-further/salient-auth` SSO system works end-to-end, including the shared database model, sign-in callbacks, session enrichment, and client-side context bridging.

---

## Table of Contents

- [SSO Architecture](#sso-architecture)
- [Sign-In Flow](#sign-in-flow)
- [Session Enrichment](#session-enrichment)
- [Client-Side Context Bridging](#client-side-context-bridging)
- [Cookie Handling](#cookie-handling)
- [Middleware Session Validation](#middleware-session-validation)

---

## SSO Architecture

All Salient ecosystem apps share a **single PostgreSQL auth database**. This is the foundation of the SSO system.

```
                    Shared Auth Database (AUTH_DB_URL)
                    +---------------------------------+
                    | User, Account, Session,         |
                    | Client, UserToClient,           |
                    | KnownApplications, Image,       |
                    | Invitation, VerificationRequest  |
                    +---------------------------------+
                       /         |          \
                      /          |           \
              App A (Next.js)  App B (Next.js)  App C (Next.js)
              - Own app DB     - Own app DB     - Own app DB
              - Same auth DB   - Same auth DB   - Same auth DB
              - Same session   - Same session   - Same session
```

**Key principle:** When a user logs into App A, their session is stored in the shared auth database. App B and App C can read that session via the NextAuth session endpoint, enabling SSO without requiring the user to re-authenticate.

**Each consuming app has:**

- Its own application database (for app-specific data)
- A connection to the shared auth database via `AUTH_DB_URL`
- The same NextAuth configuration (via `@journey-further/salient-auth/next-auth-config`)

---

## Sign-In Flow

### Providers

Two authentication providers are configured:

1. **Google OAuth** — Standard OAuth 2.0 flow with `allowDangerousEmailAccountLinking: true`
2. **Email Magic Link** — Sends a verification email with a one-time token

### signIn Callback

Source: `src/next-auth/next-auth.config.ts` lines 48-118

When a user authenticates via either provider, the `signIn` callback executes:

```
User attempts login
        |
        v
  Does user.email exist?
        |
    No --> Return false (auth fails, no email from provider)
        |
    Yes
        |
        v
  Find user in auth DB by email
        |
    Found --> Return true (auth succeeds)
        |
    Not Found
        |
        v
  Does email end with @journeyfurther.com?
        |
    No --> Return false (external users MUST be pre-created)
        |
    Yes --> Auto-create user:
            - scope: "USER"
            - isInternal: true
            - isActive: true
            - name: from provider or email prefix
            Return true (auth succeeds)
```

**Critical behavior:**

- External users (non-`@journeyfurther.com`) who are not already in the database will be **silently rejected**. They will see an error page, not a helpful message.
- The `@journeyfurther.com` domain check is **hardcoded** in the signIn callback. This is separate from `INTERNAL_USER_DOMAINS` env var used by `isInternalUserEmail()`.
- Auto-created users default to `isActive: true`. They can be deactivated later via the admin interface.

---

## Session Enrichment

Source: `src/next-auth/next-auth.config.ts` lines 120-222

Every time the session is accessed (via `auth()`, `getSession()`, or the `/api/auth/session` endpoint), the `session` callback runs a Prisma query to enrich the session with current user data:

### Prisma Query

```typescript
authPrismaClient.user.findFirst({
  select: {
    name: true,
    email: true,
    id: true,
    scope: true,
    createdAt: true,
    updatedAt: true,
    isInternal: true,
    team: true,
    isActive: true,
    clients: {
      select: {
        clientId: true,
        client: {
          select: {
            apps: {
              select: { url: true, id: true },
            },
          },
        },
      },
    },
    clientAccounts: {
      select: { clientAccountId: true },
    },
    image: {
      select: { id: true },
    },
  },
  where: { email: user.email },
});
```

### Session Object Shape

After enrichment, `session.user` contains:

```typescript
{
  name: string;             // User's display name
  email: string;            // User's email
  id: string;               // User's CUID
  scope: UserScope;         // "SUPER_ADMIN" | "ADMIN" | "USER" | "CLIENT"
  image: string | undefined; // Image ID (not URL) — use /api/v1/images/{id}
  team: string | undefined;  // Team name
  createdAt: Date;
  updatedAt: Date;
  isInternal: boolean;      // Whether user is internal staff
  isActive: boolean;        // Whether account is active
  clients: string[];        // Array of client IDs from UserToClient relations
  accounts: string[];       // Array of clientAccount IDs from UserToClientAccount
  apps: string[];           // Deduplicated array of app URLs from client->KnownApplications
}
```

**How `apps[]` is derived:**

1. Fetch all `UserToClient` relations for the user
2. For each client, get all associated `KnownApplications`
3. Extract the `url` field from each application
4. Deduplicate with `Set`

**Result:** Internal users can access all apps. External users can only access apps linked to their assigned clients.

---

## Client-Side Context Bridging

The `createAuthenticatedUserContext` factory creates a two-layer user model:

```
Layer 1: Auth Record (from shared auth DB via NextAuth session)
  - Contains: scope, isInternal, clients[], apps[], etc.
  - Read-only (driven by NextAuth session)
  - setAuthRecord() is a no-op with dev warning

Layer 2: App Record (from consuming app's own database)
  - Contains: app-specific user data
  - Fetched via getAppUser() callback
  - Updatable via setAppRecord()
```

### Data Flow

```
NextAuth Session (useSession)
        |
        v
  session.data?.user exists?
        |
    No --> status: "unauthenticated"
        |
    Yes --> authRecord = session.data.user
            authRecordStatus = "loaded"
                |
                v
        Call getAppUser(email, isInternal, isActive, clientIds)
                |
            Returns user --> appRecord = user
                             appRecordStatus = "loaded"
                             status = "authenticated"
                |
            Returns null --> createAppUser defined?
                                |
                            Yes --> Call createAppUser(authRecord)
                                    appRecord = result
                                |
                            No --> appRecordStatus = "not-found"
```

### State Values

| Field                    | Values                                                        | Meaning                   |
| ------------------------ | ------------------------------------------------------------- | ------------------------- |
| `state.status`           | `"idle"`, `"loading"`, `"authenticated"`, `"unauthenticated"` | Overall auth status       |
| `state.authRecordStatus` | `"idle"`, `"loading"`, `"loaded"`, `"not-found"`              | Auth DB user fetch status |
| `state.appRecordStatus`  | `"idle"`, `"loading"`, `"loaded"`, `"not-found"`              | App DB user fetch status  |

---

## Cookie Handling

NextAuth uses two cookies for session management:

| Cookie                             | When Used                     |
| ---------------------------------- | ----------------------------- |
| `next-auth.session-token`          | HTTP (development, non-HTTPS) |
| `__Secure-next-auth.session-token` | HTTPS (production)            |
| `next-auth.csrf-token`             | CSRF protection (HTTP)        |
| `__Secure-next-auth.csrf-token`    | CSRF protection (HTTPS)       |

The middleware's `getAuthCookies(req)` helper extracts these automatically:

```typescript
import { getAuthCookies } from "@journey-further/salient-auth/middleware";

const { csrf, session, useSecure } = getAuthCookies(req);
```

---

## Middleware Session Validation

When a request hits a protected route, the middleware validates the session in two phases:

### Phase 1: `authorized` callback (NextAuth withAuth)

```
1. Fetch /api/auth/session with forwarded cookies
2. If no session data --> return false (UNAUTHENTICATED)
3. If session expired (expires < now) --> return false (UNAUTHENTICATED)
4. If path starts with /apps/ AND user is NOT internal
   AND app URL not in user.apps[] --> return false (NO_ACCESS_APP)
5. Otherwise --> return true (proceed to Phase 2)
```

### Phase 2: Main middleware function

```
1. Check if path is explicitly public --> NextResponse.next()
2. Find matching protected path configuration
3. If no match AND not defaultProtected --> NextResponse.next()
4. Fetch session from /api/auth/session (again, for full user data)
5. If user.isActive is false --> redirect to authErrorPage?error=inactive_user
6. If path is string (auth-only) --> NextResponse.next()
7. If path is tuple [scope, pattern, actions?]:
   a. Map UserScope to AuthScope (mapUserScopeToAuthScope)
   b. Extract resource ID for OWN_DATA scope (if applicable)
   c. Check scope: hasRequiredScope(userScopes, requiredScope, user, resourceId)
   d. Check action: hasRequiredAction(method, allowedActions)
   e. If either fails --> redirect to authErrorPage with error param
8. NextResponse.next()
```

### Error Redirects

| Error Code           | Meaning                        | Redirect Target                                          |
| -------------------- | ------------------------------ | -------------------------------------------------------- |
| `UNAUTHENTICATED`    | No valid session               | signInPage with `?error=unauthenticated&callbackUrl=...` |
| `NO_ACCESS_RESOURCE` | Insufficient scope             | authErrorPage with `?error=no_access_resource`           |
| `NO_ACCESS_METHOD`   | Insufficient action permission | authErrorPage with `?error=no_access_method`             |
| `no_access_app`      | No access to proxied app       | `{SALIENT_PORTAL}/v1/apps?error=no_access_app`           |
| `inactive_user`      | User account deactivated       | authErrorPage with `?error=inactive_user`                |
