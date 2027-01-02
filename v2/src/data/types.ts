import type { Account, Bill, Entry, Item, Line, Organization, Person } from "../engine/types";
type SqlLine = Omit<Line, "qtyMilli"> & { qty: string | number | null };
export type ServerEntry = Omit<Entry, "pending"> & { lines: SqlLine[] };
export type PendingEntry = Entry & { lines: Line[] };
interface EntryRecord {
  id: string;
  server?: ServerEntry;
  pending?: PendingEntry;
  post_request?: string;
}
export type WriteFunction =
  | "post_entry"
  | "update_entry"
  | "delete_entry"
  | "restore_entry"
  | "save_person"
  | "save_account"
  | "save_item"
  | "save_bill"
  | "save_organization"
  | "save_profile"
  | "close_books"
  | "reopen_books";
export interface Failure {
  code: string;
  message: string;
  retryable: boolean;
}
/** An entry as a form showed it when it opened: what a later save is compared with. */
export interface EditBase {
  date: string;
  memo: string;
  input: unknown;
}
export interface OutboxItem {
  op_id: string;
  fn: WriteFunction;
  args: Record<string, unknown>;
  created_at: string;
  status: "queued" | "sending" | "rejected";
  error?: Failure;
  after_op_id?: string;
  /** The books refused this while work it builds on was set aside. It counts here, and goes out again after that. */
  waits_for?: string;
  prepared?: boolean;
  attempts: number;
  retry_at?: number;
  /** How often the server itself answered that it could not finish this request. Lost connections do not count. */
  failures?: number;
  /** A try ended without a yes or a no, so the server may have saved it: sent again, it must be the same request. */
  unsure?: boolean;
  /** Edits only: what the form showed when it opened, so a conflict keeps just the fields the person changed. */
  base?: EditBase;
  /** What earlier tries of this entry or edit sent before the person posted it again. Any of them may have been
   *  saved unseen, so the server showing one of these is this device's own work, not another device's. */
  tried?: EditBase[];
  /** Changes to a person or an item only: the changed fields as they were, so a newer change is never overwritten unseen. */
  was?: Record<string, unknown>;
}
export interface LocalState {
  meta: {
    userId: string;
    orgId: string;
    deviceId: string;
    cursor: number;
    synced_at?: string;
    revision: number;
    // Predecessor RPC edit versions, never sync versions.
    acknowledgements: Record<string, number>;
  };
  organizations: Organization[];
  accounts: Account[];
  people: Person[];
  items: Item[];
  bills: Bill[];
  entries: EntryRecord[];
  outbox: OutboxItem[];
}
export interface PullPage {
  cursor: number;
  more: boolean;
  organization: Organization;
  accounts: Account[];
  people: Person[];
  items: Item[];
  /** Missing from a server that predates monthly bills. */
  bills?: Bill[];
  entries: ServerEntry[];
}
export interface Transport {
  rpc<T>(fn: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T>;
  entry(orgId: string, id: string, signal?: AbortSignal): Promise<ServerEntry | null>;
}
