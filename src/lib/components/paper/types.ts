/** A DataTable column. `id` is passed back to the cell snippet. */
export interface TableColumn {
  id: string;
  label: string;
  /** numbers and dates align right */
  align?: "start" | "end";
  mono?: boolean;
  /** render this column's cells as <th scope="row"> (the row's name) */
  rowHeader?: boolean;
  /** phone list: hide the "label" prefix for this cell */
  hideLabel?: boolean;
  /** phone list: drop the cell, or run it inline with its neighbours */
  narrow?: "hide" | "inline";
  class?: string;
}

/** A header navigation link. */
export interface NavItem {
  href: string;
  label: string;
  /** short mono label such as ADMIN */
  mono?: boolean;
}

/** A labelled group in the narrow-screen menu. */
export interface NavGroup {
  label: string;
  items: NavItem[];
}
