export interface Toast {
  id: string;
  type: "success" | "error" | "info";
  message: string;
  duration?: number;
}

let items = $state<Toast[]>([]);
const timers: Record<string, ReturnType<typeof setTimeout>> = Object.create(
  null,
);
let fallbackSeq = 0;

function nextToastId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  fallbackSeq += 1;
  return `toast-${Date.now()}-${fallbackSeq}`;
}

export const toasts = {
  get items(): readonly Toast[] {
    return items;
  },
  add: (message: string, type: Toast["type"] = "info", duration = 3000) => {
    const id = nextToastId();
    items = [...items, { id, type, message, duration }];

    if (duration > 0) {
      timers[id] = setTimeout(() => toasts.remove(id), duration);
    }
  },
  remove: (id: string) => {
    const handle = timers[id];
    if (handle !== undefined) {
      clearTimeout(handle);
      delete timers[id];
    }
    items = items.filter((t) => t.id !== id);
  },
  success: (m: string) => toasts.add(m, "success"),
  error: (m: string) => toasts.add(m, "error"),
  info: (m: string) => toasts.add(m, "info"),
};
