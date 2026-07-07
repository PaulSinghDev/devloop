# Common API Patterns

Real patterns used throughout the codebase.

## POST with Validation

```typescript
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiCreated } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";
import { validateBody } from "@/lib/api/validate";
import { createThingSchema } from "@/lib/validations/thing";

export const POST = withErrorHandler(async (request: NextRequest) => {
  const user = await requireAuth();
  const data = await validateBody(request, createThingSchema);

  const record = await prisma.thing.create({
    data: { ...data, userId: user.id },
  });

  return apiCreated(record);
});
```

## Ownership Check

```typescript
import { prisma } from "@/lib/prisma/client";
import { ApiError, ApiErrorCode } from "@/lib/api/errors";

const record = await prisma.resource.findUnique({
  where: { id: resourceId },
});

if (!record) {
  throw new ApiError(ApiErrorCode.RESOURCE_NOT_FOUND);
}

if (record.userId !== user.id) {
  throw new ApiError(ApiErrorCode.FORBIDDEN);
}
```

## Wrapping Prisma Errors (P2002 Unique Constraint)

```typescript
import { Prisma } from "@prisma/client";

try {
  await prisma.thing.create({ data });
} catch (error) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new ApiError(ApiErrorCode.RESOURCE_ALREADY_EXISTS);
  }
  throw error; // re-throw unknown errors -- withErrorHandler catches them
}
```

## Dynamic Route Params

In Next.js App Router, `params` is a **Promise** — always `await` it.

```typescript
export const GET = withErrorHandler(async (request: NextRequest, { params }) => {
  const { resourceId } = await params;
  // ...
});
```

For nested dynamic routes:

```typescript
export const PATCH = withErrorHandler(async (request: NextRequest, { params }) => {
  const { parentId, childId } = await params;
  // ...
});
```

## Query Parameter Validation

### With `validateQuery` (Zod schema)

```typescript
import { validateQuery } from "@/lib/api/validate";
import { z } from "zod";

const querySchema = z.object({
  filter: z.enum(["upcoming", "past", "all"]).default("all"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const GET = withErrorHandler(async (request: NextRequest) => {
  const user = await requireAuth();
  const { filter, limit } = validateQuery(request.nextUrl.searchParams, querySchema);
  // ...
});
```

### Manual extraction (simple cases)

```typescript
const searchParams = request.nextUrl.searchParams;
const cursor = searchParams.get("cursor");
const limit = parseInt(searchParams.get("limit") || "20");
```

## Conditional PATCH Fields (Spread Pattern)

Only update fields that were provided in the request:

```typescript
const data = await validateBody(request, updateResourceSchema);

const updated = await prisma.resource.update({
  where: { id: resourceId },
  data: {
    ...(data.title !== undefined && { title: data.title }),
    ...(data.description !== undefined && { description: data.description }),
  },
});
```

## Public Routes (No Auth)

For routes that don't require authentication:

```typescript
export const POST = withErrorHandler(async (request: NextRequest) => {
  // No requireAuth() call
  const data = await validateBody(request, publicSchema);
  // ... business logic ...
  return apiCreated({ status: "pending" });
});
```

## Optional Auth Routes

For routes where auth is optional (e.g., public feed with personalization):

```typescript
import { getAuthenticatedUser } from "@/lib/api/auth";

export const GET = withErrorHandler(async (request: NextRequest) => {
  const user = await getAuthenticatedUser(); // returns null if not logged in
  // ... adjust response based on whether user is logged in ...
  return apiSuccess(data);
});
```

## Cursor-Based Pagination

```typescript
const searchParams = request.nextUrl.searchParams;
const cursor = searchParams.get("cursor");
const limit = parseInt(searchParams.get("limit") || "20");

const records = await prisma.post.findMany({
  orderBy: { createdAt: "desc" },
  take: limit + 1, // fetch one extra to check if there are more
  ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
});

const hasMore = records.length > limit;
const items = records.slice(0, limit);

return apiSuccess({
  items,
  nextCursor: hasMore ? items[items.length - 1].id : null,
});
```

## Zod Schema Convention

Validation schemas live in `lib/validations/` with one file per resource.

Naming convention: `create{Resource}Schema`, `update{Resource}Schema`.

```typescript
// lib/validations/resource.ts
import { z } from "zod";

export const createResourceSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
});

export const updateResourceSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
});

export type CreateResourceInput = z.infer<typeof createResourceSchema>;
export type UpdateResourceInput = z.infer<typeof updateResourceSchema>;
```
