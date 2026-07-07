# Handler Templates

Copy-paste templates for new API handlers. Replace placeholder names with your resource.

## GET List Handler

```typescript
// app/api/{resource}/get.handler.ts
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiSuccess } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";

// GET /api/{resource} - List resources
export const GET = withErrorHandler(async (request: NextRequest) => {
  const user = await requireAuth();

  const records = await prisma.resource.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });

  return apiSuccess(records);
});
```

## GET Single Handler

```typescript
// app/api/{resource}/[resourceId]/get.handler.ts
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiSuccess } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";
import { ApiError, ApiErrorCode } from "@/lib/api/errors";

// GET /api/{resource}/[resourceId] - Get single resource
export const GET = withErrorHandler(async (_request: NextRequest, { params }) => {
  const user = await requireAuth();
  const { resourceId } = await params;

  const record = await prisma.resource.findUnique({
    where: { id: resourceId },
  });

  if (!record) {
    throw new ApiError(ApiErrorCode.RESOURCE_NOT_FOUND);
  }

  return apiSuccess(record);
});
```

## POST Handler

```typescript
// app/api/{resource}/post.handler.ts
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiCreated } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";
import { validateBody } from "@/lib/api/validate";
import { createResourceSchema } from "@/lib/validations/resource";

// POST /api/{resource} - Create resource
export const POST = withErrorHandler(async (request: NextRequest) => {
  const user = await requireAuth();
  const data = await validateBody(request, createResourceSchema);

  const record = await prisma.resource.create({
    data: {
      ...data,
      userId: user.id,
    },
  });

  return apiCreated(record);
});
```

## PATCH Handler

```typescript
// app/api/{resource}/[resourceId]/patch.handler.ts
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiSuccess } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";
import { validateBody } from "@/lib/api/validate";
import { ApiError, ApiErrorCode } from "@/lib/api/errors";
import { updateResourceSchema } from "@/lib/validations/resource";

// PATCH /api/{resource}/[resourceId] - Update resource
export const PATCH = withErrorHandler(async (request: NextRequest, { params }) => {
  const user = await requireAuth();
  const { resourceId } = await params;
  const data = await validateBody(request, updateResourceSchema);

  const existing = await prisma.resource.findUnique({
    where: { id: resourceId },
  });

  if (!existing) {
    throw new ApiError(ApiErrorCode.RESOURCE_NOT_FOUND);
  }

  if (existing.userId !== user.id) {
    throw new ApiError(ApiErrorCode.FORBIDDEN);
  }

  const updated = await prisma.resource.update({
    where: { id: resourceId },
    data: {
      ...(data.title !== undefined && { title: data.title }),
      ...(data.description !== undefined && { description: data.description }),
    },
  });

  return apiSuccess(updated);
});
```

## DELETE Handler

```typescript
// app/api/{resource}/[resourceId]/delete.handler.ts
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { apiNoContent } from "@/lib/api/response";
import { requireAuth } from "@/lib/api/auth";
import { ApiError, ApiErrorCode } from "@/lib/api/errors";

// DELETE /api/{resource}/[resourceId] - Delete resource
export const DELETE = withErrorHandler(async (_request: NextRequest, { params }) => {
  const user = await requireAuth();
  const { resourceId } = await params;

  const existing = await prisma.resource.findUnique({
    where: { id: resourceId },
  });

  if (!existing) {
    throw new ApiError(ApiErrorCode.RESOURCE_NOT_FOUND);
  }

  if (existing.userId !== user.id) {
    throw new ApiError(ApiErrorCode.FORBIDDEN);
  }

  await prisma.resource.delete({
    where: { id: resourceId },
  });

  return apiNoContent();
});
```

## Route Re-exporter

```typescript
// app/api/{resource}/route.ts
export { GET } from "./get.handler";
export { POST } from "./post.handler";
```

```typescript
// app/api/{resource}/[resourceId]/route.ts
export { GET } from "./get.handler";
export { PATCH } from "./patch.handler";
export { DELETE } from "./delete.handler";
```

## Zod Validation Schema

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
