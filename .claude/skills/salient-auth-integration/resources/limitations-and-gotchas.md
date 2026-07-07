# Limitations and Gotchas

Complete list of limitations, common pitfalls, and workarounds for `@journey-further/salient-auth`. Each item includes an explanation and how to handle it.

---

## Table of Contents

- [Package Limitations](#package-limitations)
- [Common Pitfalls](#common-pitfalls)
- [Type Confusion](#type-confusion)
- [Production Checklist](#production-checklist)

---

## Package Limitations

### 1. NextAuth v4 Only

The package is built on NextAuth v4 (`next-auth@^4.24`). It does **not** support NextAuth v5 (Auth.js). If your app uses Auth.js v5, you cannot use this package.

### 2. No Built-in Rate Limiting

The package does not include rate limiting. You must handle this at the infrastructure level:

- **Nginx**: `limit_req_zone` directive
- **CloudFlare**: Rate limiting rules
- **Vercel**: Edge middleware rate limiting
- **AWS**: API Gateway throttling

### 3. External Users Must Be Pre-Created

Users with non-`@journeyfurther.com` email domains cannot self-register. They must be manually created in the auth database before they can log in. The signIn callback silently rejects unknown external users — they see a generic error page, not a helpful "contact your admin" message.

**Workaround:** Use the `createUser` function from `@journey-further/salient-auth/models/user` or insert directly via `authPrismaClient` to pre-create users. The invitation system (`Invitation` model) exists but is not yet fully integrated into the login flow.

### 4. Shared PostgreSQL Database Required

All consuming apps **must** connect to the same PostgreSQL database via `AUTH_DB_URL`. This is the foundation of the SSO system. You cannot use separate auth databases for different apps.

**Implication:** Database migrations must be coordinated across all consuming apps. A schema change in the auth package affects every app.

### 5. Google and Email Providers Only

Only two authentication providers are configured:

- Google OAuth 2.0
- Email magic link (SMTP-based)

No support for other OAuth providers (GitHub, Microsoft, Apple, etc.) without forking the package.

### 6. Pre-built Pages Require @journey-further/salient-ui

The `LoginPage`, `VerifyEmailPage`, and `ErrorPage` components import from `@journey-further/salient-ui`. If your app does not use salient-ui, these components will fail to render.

**Workaround:** Build custom login/error/verify pages. Use `auth()` from the lib module and NextAuth's `signIn()`/`signOut()` from `next-auth/react` directly.

### 7. No Edge Runtime Support

The package uses Prisma client for database access, which requires the Node.js runtime. Edge middleware (Vercel Edge Functions, Cloudflare Workers) is not supported.

**Next.js config:** Ensure your middleware and API routes use the Node.js runtime:

```typescript
export const runtime = "nodejs"; // Not "edge"
```

### 8. Email Provider Always Configured

The email provider is always included in the NextAuth configuration, even if SMTP environment variables are not set. If a user attempts to sign in via email magic link without SMTP configured, the request will fail silently at send time — no error is surfaced to the user.

**Workaround:** Either set all SMTP env vars or build a custom login page that hides the email option when SMTP is not configured.

### 9. No Session Caching Layer

The session callback queries the Prisma database on **every** session access (every call to `auth()`, every `/api/auth/session` request). There is no caching layer.

**Performance implication:** High-traffic apps may experience database load from session queries. Consider using `cachedAuth()` (React `cache()` wrapper) to deduplicate within a single request, but note this does not cache across requests.

### 10. allowDangerousEmailAccountLinking

Google OAuth is configured with `allowDangerousEmailAccountLinking: true`. This means if a user signs in with Google using an email that already has a magic link account, the accounts are automatically linked. This simplifies UX but has security implications — an attacker who compromises a user's Google account could gain access to their session.

---

## Common Pitfalls

### 11. Module-Level Environment Validation

The `next-auth.config.ts` file checks for `GOOGLE_AUTH_CLIENT_ID` and `GOOGLE_AUTH_CLIENT_SECRET` at **module load time** (not runtime). If these are missing, the app will crash immediately on startup with:

```
Error: Google auth credentials not found
```

This happens before any request is processed. Ensure these env vars are set in all environments (development, CI, staging, production).

**CI/testing:** If you don't need Google auth in tests, you'll still need to set dummy values:

```env
GOOGLE_AUTH_CLIENT_ID=dummy
GOOGLE_AUTH_CLIENT_SECRET=dummy
```

### 12. Middleware Path Ordering

`protectedPaths` uses `.find()` which returns the **first match**. If a generic path comes before a specific one, the specific rule is never reached.

```typescript
// BUG: "/api/*" catches everything, admin rule never fires
protectedPaths: [
  [AuthScope.INTERNAL, "/api/*"],
  [AuthScope.ADMIN, "/api/admin/*"], // Never reached!
];

// FIX: Specific first
protectedPaths: [
  [AuthScope.ADMIN, "/api/admin/*"], // Checked first
  [AuthScope.INTERNAL, "/api/*"], // Fallback
];
```

### 13. composeMiddleware Takes Rest Params

```typescript
// CORRECT
composeMiddleware(mw1, mw2, mw3);

// WRONG — will NOT work
composeMiddleware([mw1, mw2, mw3]);
```

Source: `src/middleware/compose-middleware.ts` — signature is `...middlewares: MiddlewareFunction[]`

### 14. Auto-Creation Domain Is Hardcoded

The signIn callback in `next-auth.config.ts` hardcodes `@journeyfurther.com` for auto-user-creation:

```typescript
if (!userDoc && user.email.endsWith("@journeyfurther.com")) {
  // Auto-create user
}
```

This is **separate** from the `INTERNAL_USER_DOMAINS` environment variable used by `isInternalUserEmail()`. Setting `INTERNAL_USER_DOMAINS=otherdomain.com` will make `isInternalUserEmail` recognize that domain, but the signIn callback will still only auto-create users for `@journeyfurther.com`.

### 15. Session Image Field Is an ID, Not a URL

`session.user.image` contains the **Image record ID** (from the `Image` table), not a URL. To display the image, construct the URL:

```typescript
const imageUrl = session.user.image ? `/api/v1/images/${session.user.image}` : undefined;
```

### 16. getAuthCookies Not Separately Exported

`getAuthCookies` is defined in `create-auth-middleware.ts` and exported from the middleware module. It's not available from the main package export.

```typescript
// CORRECT
import { getAuthCookies } from "@journey-further/salient-auth/middleware";

// WRONG — not available from main export
import { getAuthCookies } from "@journey-further/salient-auth";
```

### 17. setAuthRecord Is a No-Op

The `setAuthRecord` function returned by `useAuthenticatedUser()` is intentionally a no-op. The auth record is derived from the NextAuth session and cannot be manually overridden. In development, calling it logs a console warning.

Use NextAuth's session management (e.g., `signOut()`, re-authentication) to update the auth record.

---

## Type Confusion

### 18. UserScope vs AuthScope

Two different scope enums exist and are NOT interchangeable:

| Enum        | Module                    | Values                                                                    | Used By                                               |
| ----------- | ------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| `UserScope` | Prisma (`@prisma/client`) | `SUPER_ADMIN`, `ADMIN`, `USER`, `CLIENT`                                  | `checkAuth()`, `checkScopedAccess()`, database models |
| `AuthScope` | Middleware                | `ADMIN`, `INTERNAL`, `OWN_DATA`, `OWN_DATA_INTERNAL`, `OWN_DATA_EXTERNAL` | `createAuthMiddleware()`, `protectedPaths` config     |

```typescript
// CORRECT: UserScope for lib functions
import { checkScopedAccess } from "@journey-further/salient-auth/lib";
await checkScopedAccess(["ADMIN", "USER"], "MY_APP");

// CORRECT: AuthScope for middleware
import { AuthScope } from "@journey-further/salient-auth/middleware";
protectedPaths: [[AuthScope.ADMIN, "/api/admin/*"]];

// WRONG: Using AuthScope with checkScopedAccess
await checkScopedAccess(["INTERNAL"], "MY_APP"); // "INTERNAL" is not a UserScope!
```

### 19. MinimalAppUser Constraint

The generic type parameter for `createAuthenticatedUserContext<T>` must extend `MinimalAppUser`:

```typescript
type MinimalAppUser = {
  email: string;
  id: string;
  name: string;
};
```

Your app's user type must include at least these three fields. Any additional fields are allowed.

---

## Production Checklist

Before deploying to production, verify:

- [ ] `AUTH_DB_URL` points to the shared production auth database
- [ ] `NEXTAUTH_URL` is set to the production URL (not localhost)
- [ ] `NEXTAUTH_SECRET` is a unique, cryptographically random string
- [ ] `GOOGLE_AUTH_CLIENT_ID` and `GOOGLE_AUTH_CLIENT_SECRET` are set
- [ ] Google OAuth redirect URI in Google Cloud Console matches `{NEXTAUTH_URL}/api/auth/callback/google`
- [ ] Prisma migrations have been applied to the auth database
- [ ] The app is registered in the `KnownApplications` table with correct URL
- [ ] External users are pre-created in the `User` table
- [ ] `UserToClient` relationships exist for client-scoped users
- [ ] SMTP env vars are set if using email magic link
- [ ] Tailwind CSS is configured to scan salient-auth component classes
- [ ] Middleware path ordering is correct (most specific first)
- [ ] Runtime is set to `"nodejs"` (not `"edge"`)
- [ ] Rate limiting is configured at the infrastructure level
