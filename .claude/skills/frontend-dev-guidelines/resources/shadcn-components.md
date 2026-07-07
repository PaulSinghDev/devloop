# UI Components Guide (@journey-further/salient-ui)

## MANDATORY RULE

> **All UI component imports MUST come from `@journey-further/salient-ui`. NEVER import from `@/components/ui/*` directly.**

Before using any component, consult the authoritative API reference: **[salient-ui.md](salient-ui.md)**

---

## Import Pattern

```typescript
// ✅ CORRECT — single barrel import
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Skeleton,
  useToast,
  cn,
} from "@journey-further/salient-ui";

// ❌ WRONG — never use direct path imports
// import { Button } from '@/components/ui/button';
// import { cn } from '@/lib/utils';
// import { useToast } from '@/hooks/use-toast';
```

---

## Component Discovery

### Primary: salient-ui.md

Read **[salient-ui.md](salient-ui.md)** for the complete list of available components, their props, and usage examples. This is the authoritative reference.

### Secondary: ShadCN MCP Tools

The ShadCN MCP server can be used as a secondary reference for discovering upstream component patterns and examples:

#### `mcp__shadcn__search_items_in_registries`

Find components by name or description using fuzzy matching.

```json
{
  "registries": ["@shadcn"],
  "query": "button"
}
```

#### `mcp__shadcn__view_items_in_registries`

Get detailed component information including source code.

```json
{
  "items": ["@shadcn/button", "@shadcn/card"]
}
```

#### `mcp__shadcn__get_item_examples_from_registries`

Find usage examples and demos with complete implementation code.

```json
{
  "registries": ["@shadcn"],
  "query": "button-demo"
}
```

**Common query patterns:**

- `{component}-demo` (e.g., "accordion-demo", "button-demo")
- `{component} example` (e.g., "card example")
- `example-{feature}` (e.g., "example-booking-form")

#### `mcp__shadcn__list_items_in_registries`

List all available items in registries with pagination.

```json
{
  "registries": ["@shadcn"],
  "limit": 20,
  "offset": 0
}
```

#### `mcp__shadcn__get_audit_checklist`

Get a verification checklist after creating components.

---

## Combining salient-ui with Tailwind

salient-ui components are built on top of Tailwind CSS. Here's how they work together:

### salient-ui + Tailwind Workflow

- **salient-ui**: Pre-built accessible components (Button, Card, Dialog, etc.)
- **Tailwind**: Utility classes for layout, spacing, and custom styling
- **cn() helper**: Merge Tailwind classes conditionally (exported from `@journey-further/salient-ui`)

### Layout Example

```tsx
import { Button, Card, CardContent, CardHeader, CardTitle, cn } from "@journey-further/salient-ui";

function Dashboard() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
      <Card>
        <CardHeader>
          <CardTitle>Analytics</CardTitle>
        </CardHeader>
        <CardContent>{/* Table component here */}</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Actions</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Button variant="default">Primary Action</Button>
          <Button variant="outline">Secondary Action</Button>
        </CardContent>
      </Card>
    </div>
  );
}
```

### Icons

Use Lucide React icons (included with salient-ui):

```tsx
import { Search, Plus, Settings } from "lucide-react";

<Button>
  <Plus className="mr-2 h-4 w-4" />
  Add Item
</Button>;
```

---

## Best Practices

### 1. Read salient-ui.md First

Before using any component, consult the API reference to understand available props and variants.

### 2. Use the ShadCN MCP Tools for Patterns

When you need to understand a component's upstream behavior or find example implementations:

```
mcp__shadcn__get_item_examples_from_registries with "{component}-demo"
```

### 3. Customize Through CSS Variables

Components use CSS variables for theming. Customize in your globals.css:

```css
:root {
  --primary: 222.2 47.4% 11.2%;
  --primary-foreground: 210 40% 98%;
  /* ... */
}
```

### 4. Extend via Wrapper Components

Create wrapper components for project-specific variants rather than modifying salient-ui internals:

```tsx
import { Button, type ButtonProps, cn } from "@journey-further/salient-ui";

export function PrimaryButton({ className, ...props }: ButtonProps) {
  return (
    <Button className={cn("bg-brand-primary hover:bg-brand-primary/90", className)} {...props} />
  );
}
```

---

## Common Components Reference

| Component     | Use Case               | MCP Query       |
| ------------- | ---------------------- | --------------- |
| Button        | Actions, form submits  | `button`        |
| Card          | Content containers     | `card`          |
| Dialog        | Modals, confirmations  | `dialog`        |
| Dropdown Menu | Context menus, actions | `dropdown-menu` |
| Command       | Search/command palette | `command`       |
| Combobox      | Searchable select      | `combobox`      |
| Date Picker   | Date selection         | `date-picker`   |
| Table         | Simple data display    | `table`         |
| Tabs          | Tabbed interfaces      | `tabs`          |
| Toast/Sonner  | Notifications          | `sonner`        |
| Form          | Form handling with RHF | `form`          |
| Input         | Text inputs            | `input`         |
| Select        | Dropdown select        | `select`        |
| Checkbox      | Boolean inputs         | `checkbox`      |
| Switch        | Toggle inputs          | `switch`        |
