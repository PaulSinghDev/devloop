---
name: salient-auth-integration
description: Guide for implementing @journey-further/salient-auth SSO package into consuming Next.js applications. Covers installation, NextAuth route handler, middleware setup (createAuthMiddleware, composeMiddleware, withPaths, AuthScope, AuthAction), SessionProviderWrapper, createAuthenticatedUserContext, LoginPage, VerifyEmailPage, ErrorPage, environment variables, scope hierarchy, access control (checkAuth, checkAppAccess, checkClientAccess, checkScopedAccess), Prisma auth database, session enrichment, and production deployment requirements.
---

# Salient Auth Integration Guide

## Purpose

Step-by-step guide for implementing `@journey-further/salient-auth` into consuming Next.js applications. This package is an internal SSO wrapper around NextAuth v4 that enables Salient ecosystem apps to share authentication sessions via a shared PostgreSQL database.

## When to Use This Skill

- Installing and configuring `@journey-further/salient-auth` in a new app
- Setting up authentication middleware with protected routes
- Creating login, verify-email, or error pages
- Implementing the authenticated user context (auth DB + app DB bridging)
- Understanding the scope/permission system
- Configuring environment variables for production
- Debugging authentication flow issues

---

## Quick Start Checklist

### Step 1: Install

```bash
npm install @journey-further/salient-auth next-auth nodemailer
```

Requires `.npmrc` with GitHub Packages registry configured. See [setup-guide.md](./resources/setup-guide.md).

### Step 2: NextAuth Route Handler

```typescript
// app/api/auth/[...nextauth]/route.ts
import { handler } from "@journey-further/salient-auth/next-auth-config";
export const dynamic = "force-dynamic";
export { handler as GET, handler as POST };
```

### Step 3: Middleware

```typescript
// middleware.ts
import {
  createAuthMiddleware,
  composeMiddleware,
  withPaths,
  AuthScope,
} from "@journey-further/salient-auth/middleware";

export const middleware = composeMiddleware(
  withPaths(
    createAuthMiddleware({
      protectedPaths: [[AuthScope.INTERNAL, "/dashboard/*"]],
      publicPaths: ["/", "/login"],
      defaultProtected: false,
    }),
    { excludePaths: ["/api/auth/*", "/login", "/"], paths: ["/dashboard/*"] }
  )
);

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

See [middleware-reference.md](./resources/middleware-reference.md) for full API.

### Step 4: Session Provider in Layout

```typescript
// app/layout.tsx
import { SessionProviderWrapper } from "@journey-further/salient-auth/context";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SessionProviderWrapper>
          {children}
        </SessionProviderWrapper>
      </body>
    </html>
  );
}
```

### Step 5: Authenticated User Context (Recommended)

```typescript
// context/auth/provider.tsx
"use client";
import { createAuthenticatedUserContext } from "@journey-further/salient-auth/context";
import { getAppUser } from "@/lib/auth/get-app-user";

export const [AuthenticatedUserProvider, useAuthenticatedUser] = createAuthenticatedUserContext<{
  name: string;
  email: string;
  id: string;
}>(getAppUser);
```

Then nest inside `SessionProviderWrapper`:

```typescript
<SessionProviderWrapper>
  <AuthenticatedUserProvider>{children}</AuthenticatedUserProvider>
</SessionProviderWrapper>
```

### Step 6: Login Page

```typescript
// app/login/page.tsx
import { LoginPage } from "@journey-further/salient-auth/pages/login";

export default function Login() {
  return (
    <LoginPage
      logoSrc="/logo.svg"
      videos={[{ src: "/bg.mp4", mimeType: "video/mp4" }]}
      redirectUrl="/dashboard"
    />
  );
}
```

### Step 7: Verify Email Page

```typescript
// app/auth/verify-email/page.tsx
import { VerifyEmailPage } from "@journey-further/salient-auth/pages/verify-email";
export default function Page() { return <VerifyEmailPage />; }
```

### Step 8: Error Page

```typescript
// app/auth-error/page.tsx  (or /error/page.tsx)
import { ErrorPage } from "@journey-further/salient-auth/pages/error";
export default function Page() {
  return <ErrorPage links={[{ label: "Dashboard", href: "/dashboard" }]} />;
}
```

---

## Package Exports Reference

| Import Path                                          | What It Provides                                                                                                                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@journey-further/salient-auth`                      | Default — types + lib re-exports                                                                                                                    |
| `@journey-further/salient-auth/types`                | TypeScript type definitions, `isUserScope`                                                                                                          |
| `@journey-further/salient-auth/context`              | `SessionProviderWrapper`, `createAuthenticatedUserContext`                                                                                          |
| `@journey-further/salient-auth/lib`                  | `auth`, `cachedAuth`, `checkAuth`, `checkAppAccess`, `checkClientAccess`, `checkScopedAccess`, `checkUserAccess`, `authPrismaClient`, `uploadImage` |
| `@journey-further/salient-auth/client`               | `authPrismaClient` (direct Prisma client)                                                                                                           |
| `@journey-further/salient-auth/middleware`           | `createAuthMiddleware`, `composeMiddleware`, `withPaths`, `matchPath`, `AuthScope`, `AuthAction`                                                    |
| `@journey-further/salient-auth/next-auth-config`     | `nextAuthConfig`, `handler` (NextAuth route handler)                                                                                                |
| `@journey-further/salient-auth/next-auth`            | Re-exports from `next-auth`                                                                                                                         |
| `@journey-further/salient-auth/next-auth-react`      | Re-exports from `next-auth/react`                                                                                                                   |
| `@journey-further/salient-auth/next-auth-jwt`        | Re-exports from `next-auth/jwt`                                                                                                                     |
| `@journey-further/salient-auth/next-auth-middleware` | Re-exports from `next-auth/middleware`                                                                                                              |
| `@journey-further/salient-auth/providers`            | `GoogleProvider`, `EmailProvider`                                                                                                                   |
| `@journey-further/salient-auth/models/user`          | `getUser`, `getUsers`, `createUser`, `updateUser`, `deleteUser`                                                                                     |
| `@journey-further/salient-auth/models/client`        | `getClient`, `getClients`, `createClient`, `updateClient`, `deleteClient`                                                                           |
| `@journey-further/salient-auth/constants`            | `AUTH_ERROR_CODES`, `AUTH_ERROR_MAP`                                                                                                                |
| `@journey-further/salient-auth/validators`           | `validateUserInput`, `validateClientInput`, `validateEmail`                                                                                         |
| `@journey-further/salient-auth/utils`                | `uploadImage`, `isInternalUser`, `isInternalUserEmail`, `GenericAuthError`                                                                          |
| `@journey-further/salient-auth/pages/login`          | `LoginPage` component                                                                                                                               |
| `@journey-further/salient-auth/pages/verify-email`   | `VerifyEmailPage`, `isValidCallbackUrl`                                                                                                             |
| `@journey-further/salient-auth/pages/error`          | `ErrorPage` component                                                                                                                               |
| `@journey-further/salient-auth/prisma`               | Generated Prisma client                                                                                                                             |
| `@journey-further/salient-auth/tailwind-source`      | Tailwind CSS source for salient-ui styles                                                                                                           |

---

## Authentication Flow Summary

All Salient ecosystem apps share **one PostgreSQL auth database** (`AUTH_DB_URL`). When a user authenticates in any app, a session is created in that shared DB. Other apps can read the same session via NextAuth's session endpoint.

**Sign-in flow:**

1. User clicks Google or enters email for magic link
2. NextAuth authenticates via provider
3. **signIn callback** checks if user exists in auth DB by email
4. If NOT found and email is NOT `@journeyfurther.com` → **rejected** (external users must be pre-created)
5. If NOT found and email IS `@journeyfurther.com` → **auto-created** with `scope: USER`, `isInternal: true`
6. **session callback** enriches session with user's scope, clients, accounts, apps from DB

**Session contains:** `id`, `email`, `name`, `scope`, `image`, `team`, `createdAt`, `updatedAt`, `isInternal`, `isActive`, `clients[]` (client IDs), `accounts[]` (clientAccount IDs), `apps[]` (app URLs)

See [auth-flow.md](./resources/auth-flow.md) for the complete flow with Prisma queries.

---

## Scope System

### Database Scopes (UserScope — Prisma enum)

| Scope         | Level | Description                                                          |
| ------------- | ----- | -------------------------------------------------------------------- |
| `CLIENT`      | 1     | External client user — can only access own data and assigned clients |
| `USER`        | 2     | Internal user — standard access                                      |
| `ADMIN`       | 3     | Administrator — full access                                          |
| `SUPER_ADMIN` | 4     | Super administrator — full access                                    |

### Middleware Scopes (AuthScope — middleware enum)

| AuthScope           | Mapped From             | Access Level                               |
| ------------------- | ----------------------- | ------------------------------------------ |
| `ADMIN`             | SUPER_ADMIN or ADMIN    | Full access to everything                  |
| `INTERNAL`          | USER + isInternal=true  | Internal staff access                      |
| `OWN_DATA`          | CLIENT                  | Only own resources (userId/clientId match) |
| `OWN_DATA_INTERNAL` | Internal user, own data | Internal user restricted to own data       |
| `OWN_DATA_EXTERNAL` | External user, own data | External user restricted to own data       |

**Hierarchy for `checkAuth(scope)`:** CLIENT(1) < USER(2) < ADMIN(3) < SUPER_ADMIN(4). Passing `"ADMIN"` means the user needs scope >= ADMIN.

See [access-control.md](./resources/access-control.md) for all check functions.

---

## Environment Variables

| Variable                    | Required | Description                                                          |
| --------------------------- | -------- | -------------------------------------------------------------------- |
| `AUTH_DB_URL`               | Yes      | PostgreSQL connection string for shared auth database                |
| `NEXTAUTH_URL`              | Yes      | Canonical URL of the consuming app (e.g., `https://app.example.com`) |
| `NEXTAUTH_SECRET`           | Yes      | JWT signing secret — generate with `openssl rand -base64 32`         |
| `GOOGLE_AUTH_CLIENT_ID`     | Yes      | Google OAuth 2.0 client ID                                           |
| `GOOGLE_AUTH_CLIENT_SECRET` | Yes      | Google OAuth 2.0 client secret                                       |
| `EMAIL_HOST`                | No       | SMTP server host (e.g., `smtp.gmail.com`)                            |
| `EMAIL_PORT`                | No       | SMTP port (e.g., `465`)                                              |
| `EMAIL_USER`                | No       | SMTP auth username                                                   |
| `EMAIL_PASS`                | No       | SMTP auth password                                                   |
| `EMAIL_FROM`                | No       | Sender email address for magic links                                 |
| `SIGN_IN_PAGE`              | No       | Custom sign-in page path or URL (default: `/login`)                  |
| `INTERNAL_USER_DOMAINS`     | No       | Comma-separated internal email domains                               |
| `SALIENT_PORTAL`            | No       | Portal URL for app access error redirects                            |

**CRITICAL:** `GOOGLE_AUTH_CLIENT_ID` and `GOOGLE_AUTH_CLIENT_SECRET` are validated at **module import time**. If missing, the app will fail to start with a thrown error — not a runtime warning.

---

## Critical Gotchas & Limitations

1. **NextAuth v4 only** — Does NOT support NextAuth v5 / Auth.js
2. **External users must be pre-created** — CLIENT scope users cannot self-register; they must exist in the auth DB before login
3. **Shared database required** — All consuming apps MUST point to the same PostgreSQL auth database via `AUTH_DB_URL`
4. **Module-level env validation** — `next-auth.config.ts` throws at import time if Google OAuth env vars are missing — the app will not start
5. **No Edge runtime** — Uses Prisma client, which requires Node.js runtime
6. **Pre-built pages require `@journey-further/salient-ui`** — `LoginPage`, `VerifyEmailPage`, `ErrorPage` depend on salient-ui components; build custom pages if not using salient-ui
7. **Path ordering matters** — Middleware uses `.find()` (first match wins) — order `protectedPaths` from most specific to least specific
8. **`composeMiddleware` takes rest params** — Usage: `composeMiddleware(mw1, mw2)` NOT `composeMiddleware([mw1, mw2])`
9. **`checkScopedAccess` uses `UserScope`** — It uses the Prisma enum (`"ADMIN"`, `"USER"`, etc.) NOT the middleware `AuthScope` enum
10. **Auto-creation hardcodes `@journeyfurther.com`** — The signIn callback only auto-creates users for `@journeyfurther.com`, even though `isInternalUserEmail()` uses the `INTERNAL_USER_DOMAINS` env var
11. **No built-in rate limiting** — Must be handled at infrastructure level (nginx, CloudFlare, etc.)
12. **Google OAuth has `allowDangerousEmailAccountLinking: true`** — Accounts with the same email across providers are automatically linked
13. **Email provider always configured** — If SMTP env vars are missing, email magic link will fail silently at send time
14. **Session re-fetches from DB** — The session callback queries Prisma on every session access — no caching layer

See [limitations-and-gotchas.md](./resources/limitations-and-gotchas.md) for details and workarounds.

---

## Manual Actions Required for Production

1. **Provision shared PostgreSQL database** and obtain `AUTH_DB_URL` connection string
2. **Run Prisma migrations**: `npx prisma migrate deploy` or `npx prisma db push`
3. **Create Google OAuth credentials** in Google Cloud Console — set redirect URI to `{NEXTAUTH_URL}/api/auth/callback/google`
4. **Set ALL required environment variables** in production environment
5. **Register the app in `KnownApplications` table** so it appears in user session `apps[]` array
6. **Pre-create external users** in the `User` table before they can login
7. **Set up `UserToClient` relationships** for client-scoped users to link them to clients and apps
8. **Configure SMTP credentials** if using email magic link provider
9. **Generate `NEXTAUTH_SECRET`** with `openssl rand -base64 32`

---

## Resource Navigation Guide

| Resource                                                             | What It Covers                                                                                                                     |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [setup-guide.md](./resources/setup-guide.md)                         | Full step-by-step setup with complete code examples, `.npmrc` config, Tailwind source directive                                    |
| [auth-flow.md](./resources/auth-flow.md)                             | End-to-end SSO flow, signIn/session callbacks, session enrichment Prisma queries, cookie handling                                  |
| [middleware-reference.md](./resources/middleware-reference.md)       | `createAuthMiddleware` config, `AuthScope`/`AuthAction` enums, path patterns, `composeMiddleware`, `withPaths`, session validation |
| [access-control.md](./resources/access-control.md)                   | `auth`, `cachedAuth`, `checkAuth`, `checkAppAccess`, `checkClientAccess`, `checkScopedAccess`, `checkUserAccess`, return types     |
| [limitations-and-gotchas.md](./resources/limitations-and-gotchas.md) | All limitations with explanations and workarounds, common pitfalls, type confusion between UserScope and AuthScope                 |

---

## Related Skills

- **api-developer** — API route patterns, error handling, validation (consuming app's API layer)
- **frontend-dev-guidelines** — React/TypeScript patterns, salient-ui components, Tailwind CSS
- **dev-guidelines** — Conventional commits, file organization, server-side auth rule
- **test-driven-development** — Testing auth middleware, mocking NextAuth sessions
