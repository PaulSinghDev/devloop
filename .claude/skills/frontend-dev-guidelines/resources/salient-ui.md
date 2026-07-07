# @journey-further/salient-ui — Claude Skill Reference

Private React component library for Journey Further internal applications. Built with TypeScript, Tailwind CSS v4, Radix UI, and Next.js.

---

## Installation & Setup

### 1. NPM Registry (.npmrc)

```
@journey-further:registry=https://npm.pkg.github.com/
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

### 2. Install

```bash
npm install @journey-further/salient-ui
```

### 3. Peer Dependencies (must be installed separately)

```
react (>=18.3.1 <20)
react-dom (>=18.3.1 <20)
next (>=14.2.18)
next-auth (>=4.24.7)
tailwindcss (>=4.1.8)
@tailwindcss/postcss (>=4.0.8)
lucide-react (>=0.510.0)
@datadog/browser-logs (>=6.16.0 <7)
@datadog/browser-rum (>=6.16.0 <7)
```

### 4. CSS Import (in root layout or global CSS)

```css
@import "@journey-further/salient-ui/globals-css";
```

This imports the design system: CSS variables, fonts (Bw Gradual), base styles, dark mode tokens, Tailwind v4 `@theme inline` block with all custom tokens.

### 5. PostCSS Config

```js
// postcss.config.mjs
/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: { "@tailwindcss/postcss": {} },
};
export default config;
```

### 6. Tailwind Content Scanning

In your project's CSS file, add a `@source` directive so Tailwind scans salient-ui's dist classes:

```css
@source "../node_modules/@journey-further/salient-ui/dist/";
```

### 7. Required Providers

Wrap your app in `SidebarProvider` (if using sidebar) and ensure a `TooltipProvider` exists (SidebarProvider includes one automatically):

```tsx
import { SidebarProvider, SidebarInset } from "@journey-further/salient-ui";

export default function Layout({ children }) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  );
}
```

For toasts, add `<Toaster />` to your root layout:

```tsx
import { Toaster } from "@journey-further/salient-ui";

// In your layout:
<Toaster />;
```

---

## Import Patterns

| Entry Point      | Import Path                                          | Use For                                                                    |
| ---------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Main barrel      | `@journey-further/salient-ui`                        | All UI components, hooks, and utilities                                    |
| Direct component | `@journey-further/salient-ui/components/*`           | Complex components (generic-form, generic-list, generic-grid, sidebar-nav) |
| Direct UI        | `@journey-further/salient-ui/ui/*`                   | Individual UI primitives (button, card, dialog, etc.)                      |
| Utilities        | `@journey-further/salient-ui/lib`                    | `cn()` utility                                                             |
| Brand colors     | `@journey-further/salient-ui/brand-colors`           | `brandColors` object                                                       |
| CSS              | `@journey-further/salient-ui/globals-css`            | Design system stylesheet                                                   |
| Tailwind config  | `@journey-further/salient-ui/tailwind-config`        | Shared Tailwind v3 config (for projects not on v4)                         |
| PostCSS config   | `@journey-further/salient-ui/postcss-config`         | Shared PostCSS configuration                                               |
| Datadog init     | `@journey-further/salient-ui/lib/init-datadog`       | Datadog browser SDK initialization                                         |
| Sidebar nav      | `@journey-further/salient-ui/components/sidebar-nav` | `AppSidebar` and sidebar types                                             |

### Common Import Examples

```tsx
// Most components, hooks, and utilities from the main barrel:
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardFooter,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Badge,
  Input,
  Textarea,
  Label,
  Skeleton,
  Separator,
  Switch,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  Calendar,
  Pagination,
  PaginationContent,
  PaginationItem,
  Toggle,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
  Popover,
  PopoverTrigger,
  PopoverContent,
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogAction,
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  SidebarProvider,
  Sidebar,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
  Icons,
  CountUp,
  AnchorLink,
  SubmitButton,
  useToast,
  useIsMobile,
  useScreenSize,
  cn,
} from "@journey-further/salient-ui";

// Complex components via direct path:
import { GenericForm } from "@journey-further/salient-ui/components/generic-form/generic-form";
import { GenericFormField } from "@journey-further/salient-ui/components/generic-form/fields/types";

import { GenericList } from "@journey-further/salient-ui/components/generic-list/component/generic-list";
import { createGenericListContext } from "@journey-further/salient-ui/components/generic-list/context/context";
import { GenericListFilterComponent } from "@journey-further/salient-ui/components/generic-list/context/types";

import { GenericGrid } from "@journey-further/salient-ui/components/generic-grid";
import { GenericGridFilterComponent } from "@journey-further/salient-ui/components/generic-grid";

import { AppSidebar } from "@journey-further/salient-ui/components/sidebar-nav";

// DynamicIcon for rendering icons by name string:
import { DynamicIcon } from "@journey-further/salient-ui/ui/dynamic-icon";

// Brand colors:
import { brandColors } from "@journey-further/salient-ui/brand-colors";
```

---

## UI Components

### Button

Variants: `default` | `destructive` | `outline` | `secondary` | `action` | `ghost` | `link` | `input`
Sizes: `default` | `sm` | `lg` | `icon`
Rounded: `default` (full) | `none` | `xs` | `sm` | `md` | `lg` | `xl` | `full`

```tsx
<Button>Default</Button>
<Button variant="destructive" size="lg">Delete</Button>
<Button variant="action">CTA</Button>
<Button variant="outline" rounded="xs">Squared</Button>
<Button asChild><a href="/login">Login</a></Button>
```

### Card (compound pattern)

```tsx
<Card>
  <CardHeader>
    <CardTitle>Title</CardTitle>
    <CardDescription>Description</CardDescription>
  </CardHeader>
  <CardContent>Body content</CardContent>
  <CardFooter>Footer</CardFooter>
</Card>
```

### Badge

Variants: `default` | `secondary` | `destructive` | `outline`

```tsx
<Badge>Default</Badge>
<Badge variant="destructive">Error</Badge>
```

### Input, Textarea, Label

```tsx
<Label htmlFor="email">Email</Label>
<Input id="email" type="email" placeholder="you@example.com" />
<Textarea placeholder="Your message..." />
```

### Switch, Checkbox, Toggle

```tsx
<Switch checked={value} onCheckedChange={setValue} />
<Toggle pressed={bold} onPressedChange={setBold}>B</Toggle>
```

### Skeleton, Separator

```tsx
<Skeleton className="h-4 w-[200px]" />
<Separator className="my-4" />
```

### Dialog

```tsx
<Dialog>
  <DialogTrigger asChild>
    <Button>Open</Button>
  </DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Title</DialogTitle>
      <DialogDescription>Description</DialogDescription>
    </DialogHeader>
    <p>Content</p>
  </DialogContent>
</Dialog>
```

### AlertDialog

```tsx
<AlertDialog>
  <AlertDialogTrigger asChild>
    <Button variant="destructive">Delete</Button>
  </AlertDialogTrigger>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Are you sure?</AlertDialogTitle>
      <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
      <AlertDialogAction>Delete</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

### Sheet

```tsx
<Sheet>
  <SheetTrigger asChild>
    <Button>Open Sheet</Button>
  </SheetTrigger>
  <SheetContent side="right">
    <SheetHeader>
      <SheetTitle>Title</SheetTitle>
      <SheetDescription>Description</SheetDescription>
    </SheetHeader>
    <p>Content</p>
  </SheetContent>
</Sheet>
```

### Select (full compound)

```tsx
<Select value={value} onValueChange={setValue}>
  <SelectTrigger>
    <SelectValue placeholder="Choose..." />
  </SelectTrigger>
  <SelectContent>
    <SelectGroup>
      <SelectLabel>Fruits</SelectLabel>
      <SelectItem value="apple">Apple</SelectItem>
      <SelectItem value="banana">Banana</SelectItem>
    </SelectGroup>
  </SelectContent>
</Select>
```

### Form (react-hook-form integration)

Uses re-exported react-hook-form components. Pair with `zodResolver`:

```tsx
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  Input,
  Button,
} from "@journey-further/salient-ui";

const schema = z.object({ name: z.string().min(1) });

function MyForm() {
  const form = useForm({ resolver: zodResolver(schema) });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(console.log)}>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Name</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit">Submit</Button>
      </form>
    </Form>
  );
}
```

### Table

```tsx
<Table>
  <TableHeader>
    <TableRow>
      <TableHead>Name</TableHead>
      <TableHead>Email</TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>
    <TableRow>
      <TableCell>John</TableCell>
      <TableCell>john@example.com</TableCell>
    </TableRow>
  </TableBody>
</Table>
```

### Tabs

```tsx
<Tabs defaultValue="tab1">
  <TabsList>
    <TabsTrigger value="tab1">Tab 1</TabsTrigger>
    <TabsTrigger value="tab2">Tab 2</TabsTrigger>
  </TabsList>
  <TabsContent value="tab1">Content 1</TabsContent>
  <TabsContent value="tab2">Content 2</TabsContent>
</Tabs>
```

### Accordion

```tsx
<Accordion type="single" collapsible>
  <AccordionItem value="item-1">
    <AccordionTrigger>Section 1</AccordionTrigger>
    <AccordionContent>Content 1</AccordionContent>
  </AccordionItem>
</Accordion>
```

### DropdownMenu

```tsx
<DropdownMenu>
  <DropdownMenuTrigger asChild>
    <Button variant="outline">Menu</Button>
  </DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuLabel>Actions</DropdownMenuLabel>
    <DropdownMenuSeparator />
    <DropdownMenuItem>Edit</DropdownMenuItem>
    <DropdownMenuItem>Delete</DropdownMenuItem>
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuItem>Archive</DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  </DropdownMenuContent>
</DropdownMenu>
```

### Command

```tsx
<Command>
  <CommandInput placeholder="Search..." />
  <CommandList>
    <CommandEmpty>No results.</CommandEmpty>
    <CommandGroup heading="Suggestions">
      <CommandItem>Calendar</CommandItem>
      <CommandItem>Search</CommandItem>
    </CommandGroup>
  </CommandList>
</Command>
```

### Calendar

```tsx
<Calendar mode="single" selected={date} onSelect={setDate} />
```

### Tooltip

```tsx
<TooltipProvider>
  <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost">Hover me</Button>
    </TooltipTrigger>
    <TooltipContent>Tooltip text</TooltipContent>
  </Tooltip>
</TooltipProvider>
```

### Popover

```tsx
<Popover>
  <PopoverTrigger asChild>
    <Button>Open</Button>
  </PopoverTrigger>
  <PopoverContent>Popover content</PopoverContent>
</Popover>
```

### Toast (Radix-based)

```tsx
const { toast } = useToast();
toast({ title: "Success!", description: "Done.", variant: "default" });
toast({ title: "Error", description: "Something failed", variant: "destructive" });
```

### Sonner (also available)

```tsx
import { toast } from "sonner";
toast("Event created");
toast.success("Success!");
toast.error("Error!");
```

### Pagination

```tsx
<Pagination>
  <PaginationContent>
    <PaginationItem>
      <PaginationPrevious href="#" />
    </PaginationItem>
    <PaginationItem>
      <PaginationLink href="#">1</PaginationLink>
    </PaginationItem>
    <PaginationItem>
      <PaginationNext href="#" />
    </PaginationItem>
  </PaginationContent>
</Pagination>
```

### Sidebar

The `SidebarProvider` wraps your layout. It automatically includes a `TooltipProvider`. Keyboard shortcut: `Cmd+B` / `Ctrl+B` toggles the sidebar. State is persisted via a `sidebar_state` cookie.

```tsx
<SidebarProvider defaultOpen={true}>
  <Sidebar collapsible="icon" side="left">
    <SidebarHeader>Logo</SidebarHeader>
    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupLabel>Navigation</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive tooltip="Home">
                <Home /> <span>Home</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>
    <SidebarFooter>Footer</SidebarFooter>
    <SidebarRail />
  </Sidebar>
  <SidebarInset>
    <main>Page content</main>
  </SidebarInset>
</SidebarProvider>
```

Sidebar variants: `sidebar` | `floating` | `inset`
Collapsible modes: `offcanvas` | `icon` | `none`
Side: `left` | `right`

---

## Complex Components

### GenericForm

A schema-driven form component. Provide a Zod schema, a 2D field array (rows of fields), an `onSubmit` handler, and a success dialog config. It uses `react-hook-form` + `zodResolver` internally.

#### Field Types (enum `GenericFormField`)

| Value          | Description                                                     |
| -------------- | --------------------------------------------------------------- |
| `TEXT`         | Text input                                                      |
| `NUMBER`       | Number input                                                    |
| `SELECT`       | Dropdown select (options can be static array or async function) |
| `MULTI_SELECT` | Multi-select with optional "create new" option                  |
| `SWITCH`       | Toggle switch                                                   |
| `DATE`         | Date picker (uses Calendar)                                     |
| `IMAGE`        | Image file upload (max 1MB, png/jpeg only)                      |
| `CUSTOM`       | Custom render function, with optional label                     |
| `HIDDEN`       | Hidden input with static value                                  |
| `RAW`          | Raw render function, no label/description wrapper               |

#### Full Example

```tsx
import { GenericForm } from "@journey-further/salient-ui/components/generic-form/generic-form";
import {
  GenericFormField,
  type AnyGenericFormField,
} from "@journey-further/salient-ui/components/generic-form/fields/types";
import { z } from "zod";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email"),
  role: z.string().min(1, "Select a role"),
  isActive: z.boolean().default(true),
  notes: z.string().optional(),
});

// Each inner array = one row. 1 item = full width, 2 items = half width each
const fields: AnyGenericFormField<typeof schema>[][] = [
  // Row 1: name and email side by side
  [
    { type: GenericFormField.TEXT, name: "name", label: "Name", description: "Full name" },
    { type: GenericFormField.TEXT, name: "email", label: "Email", description: "Work email" },
  ],
  // Row 2: role select full width
  [
    {
      type: GenericFormField.SELECT,
      name: "role",
      label: "Role",
      description: "User role",
      options: [
        { label: "Admin", value: "admin" },
        { label: "Editor", value: "editor" },
        { label: "Viewer", value: "viewer" },
      ],
    },
  ],
  // Row 3: switch and text side by side
  [
    {
      type: GenericFormField.SWITCH,
      name: "isActive",
      label: "Active",
      description: "Enable this user",
    },
    { type: GenericFormField.TEXT, name: "notes", label: "Notes", description: "Optional notes" },
  ],
];

export function CreateUserForm() {
  return (
    <GenericForm
      schema={schema}
      fields={fields}
      onSubmit={async (data, form) => {
        const res = await fetch("/api/users", {
          method: "POST",
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          // Return validation errors to show on specific fields
          return [{ field: "email", message: "Email already exists" }];
        }
        const { id } = await res.json();
        return id; // Returning a string triggers the success dialog
      }}
      successDialog={{
        successDialogTitle: "User Created",
        successDialogDescription: "The user has been added.",
        recordPathPrefix: "/users",
        CTA: "View User",
      }}
    />
  );
}
```

#### `onSubmit` Return Types

- Return `string` (record ID) → triggers success dialog with link to `{recordPathPrefix}/{recordID}`
- Return `GenericFormValidationError[]` → sets field-level or root errors
  - `{ field: "email", message: "Already taken" }` — field error
  - `{ field: "root", message: "Server error" }` — banner error

#### `successDialog` Options

- **Object form**: `{ successDialogTitle?, successDialogDescription?, recordPathPrefix, CTA? }`
- **Function form**: `(recordID: string) => ReactNode` — full custom success content

#### `onChange` Callback (per-field)

Each field supports an optional `onChange` that receives `(value, setValue, getValues, trigger)` — useful for cascading field updates.

#### Async Select Options

For `SELECT` and `MULTI_SELECT`, options can be a static array or an async function:

```tsx
{
  type: GenericFormField.SELECT,
  name: "clientId",
  label: "Client",
  description: "Select a client",
  options: async () => {
    const clients = await fetchClients();
    return clients.map(c => ({ label: c.name, value: c.id }));
  },
}
```

#### Edit Mode

Pass `defaultValues`, `editRecordID`, and `loading` for edit forms:

```tsx
<GenericForm
  schema={schema}
  fields={fields}
  defaultValues={existingData}
  editRecordID={recordId}
  loading={isQueryLoading}
  onSubmit={handleUpdate}
  successDialog={...}
/>
```

The form auto-resets when `loading` transitions from `true` to `false`.

---

### GenericList

A data table with server-side filtering and pagination.

#### Pattern: Standalone (simple)

```tsx
import { GenericList } from "@journey-further/salient-ui/components/generic-list/component/generic-list";
import { GenericListFilterComponent } from "@journey-further/salient-ui/components/generic-list/context/types";

type User = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
};

export function UserList() {
  return (
    <GenericList<User>
      settings={{
        createNewLink: { label: "Add User", href: "/users/new" },
        columnHeaders: [
          ["name", "Name"],
          ["email", "Email"],
        ],
        dataKeys: ["name", "email"],
        customColumns: [
          {
            header: "Actions",
            render: (user) => <a href={`/users/${user.id}`}>View</a>,
          },
        ],
        filters: [
          {
            type: GenericListFilterComponent.SELECT,
            key: "role",
            label: "Role",
            options: [
              { label: "Admin", value: "admin" },
              { label: "Editor", value: "editor" },
            ],
          },
          {
            type: GenericListFilterComponent.SWITCH,
            key: "isActive",
            label: "Active Only",
          },
          {
            type: GenericListFilterComponent.COMMAND,
            key: "name",
            label: "Search",
            placeholder: "Search users...",
            options: async () => {
              const users = await fetchAllUsers();
              return users.map((u) => ({ label: u.name, value: u.id }));
            },
          },
        ],
        fetchData: async (trigger, appliedFilters, pagination) => {
          const res = await fetch(
            `/api/users?page=${pagination?.page}&size=${pagination?.pageSize}&role=${appliedFilters?.role || ""}`
          );
          const json = await res.json();
          return { data: json.users, count: json.total };
        },
      }}
      pagination={{ page: 1, pageSize: 10 }}
    />
  );
}
```

#### Pattern: Context Factory (for external access to list state)

```tsx
import { createGenericListContext } from "@journey-further/salient-ui/components/generic-list/context/context";

type User = { id: string; name: string; email: string };

const [UserListProvider, useUserList] = createGenericListContext<User>({
  columnHeaders: [
    ["name", "Name"],
    ["email", "Email"],
  ],
  dataKeys: ["name", "email"],
  fetchData: async (trigger, filters, pagination) => {
    // trigger is "init" | "pagination" | "filter"
    const res = await fetch(`/api/users`);
    const json = await res.json();
    return { data: json.users, count: json.total };
  },
});

// Use the provider and hook in your components
function UserListPage() {
  return (
    <UserListProvider>
      <UserListContent />
    </UserListProvider>
  );
}
```

#### Filter Types (enum `GenericListFilterComponent`)

| Value              | Description                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `COMMAND`          | Searchable command palette dropdown. Requires `options`. Supports `triggerLabel`, `defaultValue`. |
| `SELECT`           | Standard select dropdown. Requires `options`. Supports `defaultValue`.                            |
| `MULTI_SELECT`     | Multi-select with checkboxes. Requires `options`. Supports `triggerLabel`, `defaultValue`.        |
| `SWITCH`           | Boolean toggle. Supports `defaultValue`, `activeLabel`, `inactiveLabel`.                          |
| `CUSTOM_COMPONENT` | Custom render function. Receives `useGenericList` hook.                                           |
| `DATE`             | Date picker filter.                                                                               |
| `DATE_RANGE`       | Date range picker filter.                                                                         |

#### `fetchData` Signature

```tsx
fetchData: (
  trigger: "init" | "pagination" | "filter",
  appliedFilters?: Record<
    keyof DataType,
    string | string[] | boolean | Date | DateRange | FilterOptionType | FilterOptionType[]
  >,
  pagination?: { page: number; pageSize: number; totalRecords?: number; totalPages?: number }
) => Promise<{ data: DataType[]; count: number }>;
```

The `trigger` parameter indicates WHY the fetch was called — useful for logging or conditional logic.

---

### GenericGrid

Card-based grid layout with the same filtering and pagination system as GenericList but renders cards instead of table rows.

#### Default Data Type

If you don't provide a custom type, GenericGrid expects `GenericGridDataType`:

```tsx
type GenericGridDataType = {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  url: string;
  tags?: string[];
  category?: string;
  createdAt?: string;
  updatedAt?: string;
};
```

#### Custom Data Type with `dataKeyMapping`

For custom types, map your keys to the default grid fields:

```tsx
import { GenericGrid } from "@journey-further/salient-ui/components/generic-grid";
import { GenericGridFilterComponent } from "@journey-further/salient-ui/components/generic-grid";

type Product = {
  productId: string;
  productName: string;
  summary: string;
  link: string;
  category: string;
};

<GenericGrid<Product>
  settings={{
    columnHeaders: [
      ["productName", "Name"],
      ["category", "Category"],
    ],
    dataKeys: ["productName", "category"],
    dataKeyMapping: {
      id: "productId",
      title: "productName",
      description: "summary",
      url: "link",
    },
    filters: [
      {
        type: GenericGridFilterComponent.SELECT,
        key: "category",
        label: "Category",
        options: [
          { label: "Electronics", value: "electronics" },
          { label: "Clothing", value: "clothing" },
        ],
      },
    ],
    fetchData: async (appliedFilters, pagination) => {
      const res = await fetch("/api/products");
      const json = await res.json();
      return { data: json.products, count: json.total };
    },
    cardRender: (product, index) => (
      <Card key={product.productId}>
        <CardHeader>
          <CardTitle>{product.productName}</CardTitle>
        </CardHeader>
        <CardContent>{product.summary}</CardContent>
      </Card>
    ),
    gridClassName: "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
  }}
  pagination={{ page: 1, pageSize: 12 }}
/>;
```

#### GenericGrid Filter Types (enum `GenericGridFilterComponent`)

| Value              | Description                  |
| ------------------ | ---------------------------- |
| `COMMAND`          | Searchable command palette   |
| `SELECT`           | Dropdown select              |
| `MULTI_SELECT`     | Multi-select with checkboxes |
| `SWITCH`           | Boolean toggle               |
| `CUSTOM_COMPONENT` | Custom render function       |

#### GenericGrid `fetchData` Signature

Note: GenericGrid's fetchData does NOT have the `trigger` parameter (unlike GenericList):

```tsx
fetchData: (
  appliedFilters?: Partial<
    Record<keyof DataType, string | string[] | boolean | FilterOptionType | FilterOptionType[]>
  >,
  pagination?: { page: number; pageSize: number; totalRecords?: number; totalPages?: number }
) => Promise<{ data: DataType[]; count: number } | null>;
```

#### Additional GenericGrid Props

- `initialData?: DataType[]` — pre-populate data without fetching
- `initialFilters?: Partial<GenericGridFiltersType<DataType>>` — pre-set filter values
- `settings.wrapperProps` — HTML attributes for outer wrapper div
- `settings.containerProps` — HTML attributes for grid container div
- `settings.gridClassName` — CSS classes added to the grid element

---

### AppSidebar

Application sidebar with role-based navigation. Must be inside a `SidebarProvider`.

#### Link Types

```tsx
import { AppSidebar } from "@journey-further/salient-ui/components/sidebar-nav";
import type {
  BasicLink,
  TopLevelLink,
  SubLink,
} from "@journey-further/salient-ui/components/sidebar-nav";
```

**BasicLink** — simple navigation:

```tsx
{ label: "Dashboard", href: "/v1/dashboard", icon: "LayoutDashboard" }
```

**TopLevelLink with subLinks** — collapsible group:

```tsx
{
  label: "Admin",
  icon: "Settings",
  scope: "ADMIN",
  subLinks: [
    { label: "Users", href: "/admin/users" },
    { label: "Roles", href: "/admin/roles", scope: "ADMIN" },
  ],
}
```

**TopLevelLink with children** — custom collapsible content:

```tsx
{
  label: "Chat History",
  icon: "MessageSquare",
  children: <ChatHistoryList />,
  defaultOpen: true,
}
```

#### Scope-Based Access Control

| `LinkScope`  | Visible To              |
| ------------ | ----------------------- |
| `"ADMIN"`    | ADMIN, SUPER_ADMIN, GOD |
| `"INTERNAL"` | Everyone except CLIENT  |
| `undefined`  | All users               |

#### Full Example

```tsx
import { SidebarProvider, SidebarInset } from "@journey-further/salient-ui";
import { AppSidebar } from "@journey-further/salient-ui/components/sidebar-nav";

const links = [
  { label: "Dashboard", href: "/v1/dashboard", icon: "LayoutDashboard" },
  { label: "Clients", href: "/clients", icon: "Clients" },
  {
    label: "Admin",
    icon: "Settings",
    scope: "ADMIN" as const,
    subLinks: [
      { label: "Users", href: "/admin/users" },
      { label: "Settings", href: "/admin/settings" },
    ],
  },
];

export default function Layout({ children }) {
  return (
    <SidebarProvider>
      <AppSidebar
        links={links}
        showSalientLinks={true}
        user={{
          name: "Jane Doe",
          email: "jane@journeyfurther.com",
          scope: "ADMIN",
          image: "/avatar.jpg",
          profileClickHandler: async (e) => {
            e.preventDefault();
            // handle profile click
          },
        }}
      />
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  );
}
```

#### Available Icons

Standard Lucide icons by name (e.g., `"LayoutDashboard"`, `"Settings"`, `"MessageSquare"`) plus custom icons: `"Dashboard"`, `"Users"`, `"Clients"`, `"Budget"`, `"Assumptions"`, `"SliderHorizontal"`, `"LogoPrimary"`, `"LogoLight"`.

---

## Hooks

### `useToast()`

```tsx
const { toast, toasts, dismiss } = useToast();

toast({ title: "Hello", description: "World" });
toast({ title: "Error", variant: "destructive" });
dismiss(); // dismiss all
dismiss(toastId); // dismiss specific
```

Toast returns `{ id, dismiss, update }` for programmatic control.

### `useIsMobile()`

Returns `boolean`. Uses `matchMedia` with 768px breakpoint.

```tsx
const isMobile = useIsMobile(); // true if viewport < 768px
```

### `useScreenSize()`

Returns `{ width: number, height: number }`. Auto-updates on resize.

```tsx
const { width, height } = useScreenSize();
const columns = width < 768 ? 1 : width < 1024 ? 2 : 3;
```

### `useSidebar()`

Must be inside `SidebarProvider`. Returns sidebar state and controls.

```tsx
const { state, open, setOpen, openMobile, setOpenMobile, isMobile, toggleSidebar } = useSidebar();
// state: "expanded" | "collapsed"
```

---

## Utilities

### `cn(...inputs)`

Combines `clsx` + `tailwind-merge` for intelligent class merging:

```tsx
cn("px-2 py-1", isActive && "bg-blue-500", className);
cn("text-sm text-lg"); // → "text-lg" (Tailwind conflict resolution)
```

### `brandColors`

Complete brand color palette object. Colors: `purple`, `blue`, `violet`, `orange`, `green`, `lavender`, `yellow` (each with 50-950 shades), plus `muted`, `dark`, `grey`, `white`, `light`, `lightGrey`, `destructive`.

```tsx
import { brandColors } from "@journey-further/salient-ui/brand-colors";
brandColors.purple["600"]; // "#7423ff"
brandColors.green["500"]; // "#12e896"
brandColors.destructive; // "#ef4444"
```

### `Icons`

Object map of pre-configured icon components. Common keys: `add`, `check`, `close`, `delete`, `edit`, `search`, `settings`, `spinner`, `filter`, `download`, `sparkles`, `email`, `calendar`, `arrowUp`, `arrowDown`, `chevronDown`, `chevronUp`, `chevronRight`, `more`, `externalLink`, `eye`, `copy`, `play`, `pause`, `loaderCircle`, `menu`, etc.

```tsx
<Icons.spinner className="size-4 animate-spin" />
<Icons.add className="size-4" />
```

### `DynamicIcon`

Renders an icon by string name (Lucide or custom). Uses `next/dynamic` for code splitting.

```tsx
import { DynamicIcon } from "@journey-further/salient-ui/ui/dynamic-icon";

<DynamicIcon icon="LayoutDashboard" className="size-5" />
<DynamicIcon icon="LogoPrimary" />
```

### `AnchorLink`

Wrapper around Next.js `Link` with optional button styling:

```tsx
<AnchorLink href="/users/123">View User</AnchorLink>
<AnchorLink href="/new" asButton buttonProps={{ variant: "default" }}>Create New</AnchorLink>
```

### `SubmitButton`

Button with built-in loading spinner:

```tsx
<SubmitButton type="submit" isPending={isLoading}>
  Submit
</SubmitButton>
```

### `CountUp`

Animated number counter:

```tsx
<CountUp target={1234} />
<CountUp target={99.5} formatNumber={false} timeLimit={2000} />
```

Props: `target` (number), `formatNumber` (default true, uses Intl.NumberFormat), `timeLimit` (animation duration ms, default 1000).

---

## Common Pitfalls

### GenericForm

1. **2D field array layout**: Each inner array = one row. 1 item → `grid-cols-1` (full width). 2 items → `grid-cols-2` (half each). Don't put 3+ items in one inner array.
2. **onSubmit must return string or error array**: Return the record ID string for success, or an array of `{ field, message }` for errors. Don't return `void` or `undefined`.
3. **Edit form reset**: The form resets when `loading` goes from `true` → `false`. Always pass `loading` from your query's `isLoading` state when editing, otherwise default values won't populate.
4. **Select options**: Can be `SelectOption[]` or `() => Promise<SelectOption[]>`. The async form is called on mount.
5. **HIDDEN field**: Requires a `value: string` property (not from form state).
6. **CUSTOM vs RAW fields**: `CUSTOM` gets a label/description wrapper and `FormField` integration. `RAW` gets nothing — just your render function output placed in the grid.

### GenericList

1. **fetchData trigger parameter**: The first arg is `"init" | "pagination" | "filter"`. Don't ignore it if you need conditional logic.
2. **Filter options can be async**: Pass `() => Promise<FilterOptionType[]>` for dynamic filter options.
3. **Context factory pattern**: Use `createGenericListContext<DataType>(settings)` when you need to access list state from outside the component (e.g., refresh data from a sibling component).

### GenericGrid

1. **fetchData has NO trigger parameter**: Unlike GenericList, GenericGrid's fetchData only takes `(appliedFilters, pagination)`.
2. **dataKeyMapping is required for custom types**: If your data type doesn't match `GenericGridDataType`, you MUST provide `dataKeyMapping` with `id`, `title`, `description`, and `url` mappings.
3. **dataKeyMapping must be `undefined` or `null` for default type**: When using `GenericGridDataType`, set `dataKeyMapping: undefined`.

### AppSidebar

1. **Must be inside SidebarProvider**: Will throw if rendered outside.
2. **Scope filtering is hierarchical**: ADMIN links are hidden from non-admin users. INTERNAL links are hidden from CLIENT users only. No scope = visible to all.
3. **Custom icons**: The `icon` prop accepts Lucide icon names AND custom icon names (`"Dashboard"`, `"Users"`, `"Clients"`, `"Budget"`, `"Assumptions"`, `"SliderHorizontal"`, `"LogoPrimary"`, `"LogoLight"`).
4. **TopLevelLink must have `subLinks` or `children`**, not `href`. If you need a direct link with an icon, use `BasicLink`.

### Sidebar

1. **Cookie persistence**: State is saved to `sidebar_state` cookie (7-day max age).
2. **Keyboard shortcut**: `Cmd+B` / `Ctrl+B` toggles sidebar. This is always active when SidebarProvider is mounted.
3. **Mobile**: Sidebar renders as a Sheet on mobile (< 768px).

### Tailwind CSS v4

1. **No `tailwind.config.js` needed for v4**: The design tokens are defined in `globals.css` via `@theme inline` blocks.
2. **CSS import order matters**: Import `@journey-further/salient-ui/globals-css` BEFORE your own styles.
3. **`@source` directive**: Add `@source "../node_modules/@journey-further/salient-ui/dist/";` so Tailwind picks up classes used in the library's compiled output.
