# Setup Guide

Complete step-by-step setup for integrating `@journey-further/salient-auth` into a consuming Next.js application. All code examples are verified against the canonical `example/` directory in the salient-auth repository.

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Step 1: Configure npm Registry](#step-1-configure-npm-registry)
- [Step 2: Install Package](#step-2-install-package)
- [Step 3: NextAuth Route Handler](#step-3-nextauth-route-handler)
- [Step 4: Middleware](#step-4-middleware)
- [Step 5: Session Provider in Layout](#step-5-session-provider-in-layout)
- [Step 6: Authenticated User Context](#step-6-authenticated-user-context)
- [Step 7: Login Page](#step-7-login-page)
- [Step 8: Verify Email Page](#step-8-verify-email-page)
- [Step 9: Error Page](#step-9-error-page)
- [Step 10: Tailwind CSS Configuration](#step-10-tailwind-css-configuration)
- [Step 11: Environment Variables](#step-11-environment-variables)

---

## Prerequisites

- Node.js >= 22
- Next.js >= 14
- Access to the shared Salient auth PostgreSQL database
- Google OAuth 2.0 credentials
- GitHub Packages access token (for `@journey-further` scope)

---

## Step 1: Configure npm Registry

Create or update `.npmrc` in your project root to point `@journey-further` scoped packages to GitHub Packages:

```
@journey-further:registry=https://npm.pkg.github.com/
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

Set `GITHUB_TOKEN` in your environment with a personal access token that has `read:packages` scope.

---

## Step 2: Install Package

```bash
npm install @journey-further/salient-auth next-auth nodemailer
```

**Optional** (required for pre-built UI pages):

```bash
npm install @journey-further/salient-ui
```

**Optional** (required for image upload/compression):

```bash
npm install sharp
```

---

## Step 3: NextAuth Route Handler

Create the NextAuth catch-all API route. This is the single entry point for all NextAuth operations (sign in, sign out, session, callback, etc.).

```typescript
// app/api/auth/[...nextauth]/route.ts
import { handler } from "@journey-further/salient-auth/next-auth-config";

export const dynamic = "force-dynamic";

export { handler as GET, handler as POST };
```

**What this does:** Re-exports the pre-configured NextAuth handler which includes:

- Google OAuth provider
- Email magic link provider
- PrismaAdapter connected to the shared auth database
- signIn callback (user validation + auto-creation for internal users)
- session callback (enriches session with scope, clients, apps)
- Custom pages configuration (login, error)

---

## Step 4: Middleware

Create `middleware.ts` in your project root. The canonical pattern uses `composeMiddleware` + `withPaths`:

### Basic Example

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
    {
      excludePaths: ["/api/auth/*", "/login", "/"],
      paths: ["/dashboard/*"],
    }
  )
);

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

### Advanced Example (Multiple Scopes + Actions)

```typescript
// middleware.ts
import {
  createAuthMiddleware,
  composeMiddleware,
  withPaths,
  AuthScope,
  AuthAction,
} from "@journey-further/salient-auth/middleware";

export const middleware = composeMiddleware(
  withPaths(
    createAuthMiddleware({
      protectedPaths: [
        // Most specific first! (.find() returns first match)
        [AuthScope.ADMIN, "/api/admin/*", [AuthAction.ALL]],
        [AuthScope.OWN_DATA, "/api/users/:id/*", [AuthAction.READ, AuthAction.UPDATE]],
        [AuthScope.INTERNAL, "/api/internal/*", [AuthAction.ALL]],
        // String paths = auth-only (any authenticated user)
        "/dashboard",
        "/dashboard/*",
      ],
      publicPaths: ["/", "/login", "/auth/*", "/api/auth/*", "/api/public/*"],
      defaultProtected: false,
      signInPage: "/login",
      authErrorPage: "/auth-error",
    }),
    {
      excludePaths: ["/api/auth/*", "/login", "/", "/auth/*"],
      paths: ["/dashboard/*", "/api/*"],
    }
  )
);

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

See [middleware-reference.md](./middleware-reference.md) for the full API.

---

## Step 5: Session Provider in Layout

Wrap your app with `SessionProviderWrapper` in the root layout. This is a `"use client"` component that provides NextAuth's session context to all child components.

```typescript
// app/layout.tsx
import type { Metadata } from "next";
import { SessionProviderWrapper } from "@journey-further/salient-auth/context";

export const metadata: Metadata = {
  title: "My App",
  description: "My Salient ecosystem app",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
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

---

## Step 6: Authenticated User Context

The `createAuthenticatedUserContext` factory creates a React context that bridges the **auth DB user** (from NextAuth session) with your **app-specific user** (from your app's database).

### Step 6a: Create the getAppUser function

```typescript
// lib/auth/get-app-user.ts
export const getAppUser = async (
  email: string,
  isInternal?: boolean,
  isActive?: boolean,
  clientIds?: string[]
) => {
  // Fetch your app's user record using the authenticated email
  const res = await fetch(`/api/users?email=${encodeURIComponent(email)}`);
  if (!res.ok) return null;
  return res.json();
};
```

### Step 6b: Create the provider

```typescript
// context/auth/provider.tsx
"use client";

import { createAuthenticatedUserContext } from "@journey-further/salient-auth/context";
import { getAppUser } from "@/lib/auth/get-app-user";

// Define your app's user type (must extend MinimalAppUser: { email, id, name })
type AppUser = {
  id: string;
  email: string;
  name: string;
  // ... your app-specific fields
};

export const [AuthenticatedUserProvider, useAuthenticatedUser] =
  createAuthenticatedUserContext<AppUser>(getAppUser);
```

### Step 6c: Optional auto-create on first login

```typescript
// context/auth/provider.tsx
"use client";

import { createAuthenticatedUserContext } from "@journey-further/salient-auth/context";
import { getAppUser } from "@/lib/auth/get-app-user";
import type { User as AuthUser } from "next-auth";

type AppUser = { id: string; email: string; name: string };

const createAppUser = async (authRecord: AuthUser): Promise<AppUser | null> => {
  const res = await fetch("/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: authRecord.email,
      name: authRecord.name,
    }),
  });
  return res.ok ? res.json() : null;
};

export const [AuthenticatedUserProvider, useAuthenticatedUser] =
  createAuthenticatedUserContext<AppUser>(getAppUser, createAppUser);
```

### Step 6d: Nest in layout

```typescript
// app/layout.tsx
import { SessionProviderWrapper } from "@journey-further/salient-auth/context";
import { AuthenticatedUserProvider } from "@/context/auth/provider";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SessionProviderWrapper>
          <AuthenticatedUserProvider>
            {children}
          </AuthenticatedUserProvider>
        </SessionProviderWrapper>
      </body>
    </html>
  );
}
```

### Step 6e: Use in components

```typescript
"use client";

import { useAuthenticatedUser } from "@/context/auth/provider";

export function UserGreeting() {
  const { user, state } = useAuthenticatedUser();

  if (state.status === "loading") return <p>Loading...</p>;
  if (state.status === "unauthenticated") return <p>Please sign in</p>;

  return (
    <div>
      <p>Auth record: {user.authRecord?.name} ({user.authRecord?.scope})</p>
      <p>App record: {user.appRecord?.name}</p>
      <p>App record status: {state.appRecordStatus}</p>
    </div>
  );
}
```

---

## Step 7: Login Page

The pre-built `LoginPage` is a server component with a video background, Google OAuth button, and magic link email dialog. Requires `@journey-further/salient-ui`.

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

**Props:**

- `logoSrc: string` — Path to logo image (required)
- `videos: { src: string; mimeType: string }[]` — Background video sources (required)
- `redirectUrl: string` — Where to redirect after successful login (required)

**Behavior:** If the user already has a valid session, they are automatically redirected to `redirectUrl`.

---

## Step 8: Verify Email Page

The `VerifyEmailPage` protects magic-link tokens from phishing scanners by requiring a user-initiated button click before redirecting. This prevents automated GET requests from consuming the token.

```typescript
// app/auth/verify-email/page.tsx
import { VerifyEmailPage } from "@journey-further/salient-auth/pages/verify-email";

export default function Page() {
  return <VerifyEmailPage />;
}
```

**How it works:**

1. Reads `callbackUrl` from search params
2. Validates the callback URL points to the same origin
3. Requires user to click "Continue to Sign In" button
4. Only then redirects to the NextAuth callback URL to consume the token

---

## Step 9: Error Page

The `ErrorPage` displays authentication errors with action buttons (clear cookies, back to login) and a sidebar navigation.

```typescript
// app/auth-error/page.tsx  (or wherever authErrorPage points)
import { ErrorPage } from "@journey-further/salient-auth/pages/error";

export default function Page() {
  return (
    <ErrorPage
      links={[
        { label: "Dashboard", href: "/dashboard" },
        { label: "Settings", href: "/settings" },
      ]}
    />
  );
}
```

**Props:**

- `links: (TopLevelLink | BasicLink)[]` — Sidebar navigation links (from `@journey-further/salient-ui` types)

**Note:** This component reads `?error=` from the URL search params and displays the corresponding error message from `AUTH_ERROR_MAP`.

---

## Step 10: Tailwind CSS Configuration

If using `@journey-further/salient-ui` components in the pre-built pages, you need to include the salient-auth Tailwind source so that Tailwind can scan the component classes.

### Tailwind v4

Add to your main CSS file:

```css
@source "../node_modules/@journey-further/salient-auth/tailwind-source.css";
```

### Tailwind v3

Add to `tailwind.config.ts`:

```typescript
content: [
  // ... your app's content paths
  "./node_modules/@journey-further/salient-auth/dist/**/*.{js,ts,jsx,tsx}",
],
```

---

## Step 11: Environment Variables

Create `.env.local` for development:

```env
# Required
AUTH_DB_URL=postgresql://user:password@localhost:5432/salient_auth
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=your-secret-here
GOOGLE_AUTH_CLIENT_ID=your-google-client-id
GOOGLE_AUTH_CLIENT_SECRET=your-google-client-secret

# Optional — Email magic link
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=465
EMAIL_USER=your-email@gmail.com
EMAIL_PASS=your-app-password
EMAIL_FROM=noreply@yourdomain.com

# Optional — Customization
SIGN_IN_PAGE=/login
INTERNAL_USER_DOMAINS=journeyfurther.com,yourdomain.com
SALIENT_PORTAL=https://portal.salient.com
```

**For production:** Set these in your deployment platform (Vercel, AWS, etc.). Never commit `.env` files with real credentials.

**Google OAuth redirect URI:** Set in Google Cloud Console to `{NEXTAUTH_URL}/api/auth/callback/google`
