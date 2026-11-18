import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CornerDownLeft, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { navFor, type NavItem } from "./nav";

/**
 * Quick navigation for signed-in users: Ctrl+K / Cmd+K (or the sidebar button) opens a list of
 * every page available to the current role; type to filter, arrows to move, Enter to open.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { role, approved } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const items = useMemo(() => {
    const seen = new Set<string>();
    const all: Array<NavItem & { group: string }> = [];
    for (const group of navFor(role, approved)) {
      for (const item of group.items) {
        if (seen.has(item.to)) continue;
        seen.add(item.to);
        all.push({ ...item, group: group.label ?? "Main" });
      }
    }
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((item) =>
      words.every((word) => `${item.label} ${item.group}`.toLowerCase().includes(word)),
    );
  }, [role, approved, query]);

  useEffect(() => setActive(0), [query, open]);
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (item: NavItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    void navigate({ to: item.to });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[20%] max-w-lg translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Go to a page</DialogTitle>
        <DialogDescription className="sr-only">
          Type to filter the pages, use the arrow keys to choose and Enter to open.
        </DialogDescription>
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${active}` : undefined}
            aria-label="Search pages"
            placeholder="Go to a page…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((index) => Math.min(index + 1, items.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((index) => Math.max(index - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                go(items[active]);
              }
            }}
            className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <ul id="palette-list" role="listbox" ref={listRef} className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">
              No matching page.
            </li>
          )}
          {items.map((item, index) => (
            <li
              key={item.to}
              id={`palette-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onClick={() => go(item)}
              onKeyDown={() => undefined}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                index === active ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
              )}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{item.label}</span>
              <span
                className={cn(
                  "text-xs",
                  index === active ? "text-primary-foreground/80" : "text-muted-foreground",
                )}
              >
                {item.group}
              </span>
              {index === active && <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
