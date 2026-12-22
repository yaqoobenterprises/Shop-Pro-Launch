import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Book } from "../engine/book";
import type { Draft } from "../engine/types";
import { Atom } from "./observable";
import type { BookStore } from "./book-store";
import type { DataRuntime } from "./runtime";
import type { SyncStatus } from "./status";
import { AppError } from "./supabase";
const Context = createContext<DataRuntime | null>(null);
export function DataProvider({
  runtime,
  children,
}: {
  runtime: DataRuntime;
  children: ReactNode;
}) {
  return createElement(Context.Provider, { value: runtime }, children);
}
export function useRuntime() {
  const value = useContext(Context);
  if (!value) throw new Error("DataProvider is required");
  return value;
}
interface Source<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): T;
}
export function useSelected<T, S>(
  source: Source<T>,
  selector: (value: T) => S,
  equal: (a: S, b: S) => boolean = Object.is,
): S {
  const selection = useRef<{
    input: T;
    selector: (value: T) => S;
    value: S;
  } | null>(null);
  const get = useCallback(() => {
    const input = source.getSnapshot(),
      old = selection.current;
    if (old && Object.is(input, old.input) && selector === old.selector)
      return old.value;
    const next = selector(input),
      value = old && equal(old.value, next) ? old.value : next;
    selection.current = { input, selector, value };
    return value;
  }, [source, selector, equal]);
  return useSyncExternalStore(source.subscribe, get, get);
}
const emptyBook = new Atom<Book | null>(null),
  emptyOrgs = new Atom<never[]>([]),
  emptyOrg = new Atom<string | null>(null);
const emptySync = new Atom<SyncStatus>({
  state: "offline",
  pending: 0,
  rejected: 0,
});
export function useWorkspace() {
  const runtime = useRuntime();
  return useSyncExternalStore(
    runtime.workspace$.subscribe,
    runtime.workspace$.getSnapshot,
    runtime.workspace$.getSnapshot,
  );
}
export function useSession() {
  const { auth } = useRuntime();
  return useSyncExternalStore(
    auth.session$.subscribe,
    auth.session$.getSnapshot,
    auth.session$.getSnapshot,
  );
}
export function useOrg() {
  const { orgs } = useWorkspace();
  const businesses = useSelected(orgs?.businesses$ ?? emptyOrgs, (v) => v),
    selected = useSelected(orgs?.selected$ ?? emptyOrg, (v) => v);
  return {
    businesses,
    selected,
    select: (id: string | null) => orgs?.select(id),
    createOrganization: async (name: string, ownerName: string) => {
      if (!orgs) throw new AppError("auth", "Sign in first");
      return orgs.createOrganization(name, ownerName);
    },
  };
}
export function useBook<T>(
  selector: (book: Book | null) => T,
  equal?: (a: T, b: T) => boolean,
) {
  const { book } = useWorkspace();
  return useSelected(book ?? emptyBook, selector, equal);
}
export function useSync() {
  const { sync } = useWorkspace();
  return useSelected(sync?.status ?? emptySync, (v) => v);
}
function useMutation<A extends unknown[], R>(
  mutation: (book: BookStore, ...args: A) => Promise<R>,
) {
  const { book } = useWorkspace();
  return useCallback(
    (...args: A) => {
      if (!book)
        return Promise.reject(
          new AppError("business", "Choose a business first"),
        );
      return mutation(book, ...args);
    },
    [book, mutation],
  );
}
const post = (b: BookStore, d: Draft) => b.post(d),
  update = (b: BookStore, id: string, d: Omit<Draft, "id" | "kind">) =>
    b.update(id, d),
  remove = (b: BookStore, id: string) => b.remove(id),
  restore = (b: BookStore, id: string) => b.restore(id);
export const usePostEntry = () => useMutation(post);
export const useUpdateEntry = () => useMutation(update);
export const useDeleteEntry = () => useMutation(remove);
export const useRestoreEntry = () => useMutation(restore);
const savePerson = (b: BookStore, p: Record<string, unknown>) =>
    b.write("save_person", p),
  saveAccount = (b: BookStore, p: Record<string, unknown>) =>
    b.write("save_account", p),
  saveItem = (b: BookStore, p: Record<string, unknown>) =>
    b.write("save_item", p),
  saveBill = (b: BookStore, p: Record<string, unknown>) =>
    b.write("save_bill", p),
  saveOrganization = (b: BookStore, p: Record<string, unknown>) =>
    b.write("save_organization", p),
  saveProfile = (b: BookStore, p: Record<string, unknown>) =>
    b.write("save_profile", p);
const close = (b: BookStore, through: string) =>
    b.write("close_books", { through }),
  reopen = (b: BookStore) => b.write("reopen_books");
export const useSavePerson = () => useMutation(savePerson);
export const useSaveAccount = () => useMutation(saveAccount);
export const useSaveBill = () => useMutation(saveBill);
export const useSaveItem = () => useMutation(saveItem);
export const useSaveOrganization = () => useMutation(saveOrganization);
export const useSaveProfile = () => useMutation(saveProfile);
export const useCloseBooks = () => useMutation(close);
export const useReopenBooks = () => useMutation(reopen);

export function useAppPhase() {
  const runtime = useRuntime();
  return useSelected(runtime.phase$, value => value);
}
export const useBusiness = () => useBook(book => book?.organization ?? null);
const noRejected: import("./types").OutboxItem[] = [];
const emptyState = new Atom<import("./types").OutboxItem[]>(noRejected);
export function useRejected() {
  const { store } = useWorkspace();
  const source = store ?? emptyState;
  return useSelected(source as Source<import("./types").LocalState | import("./types").OutboxItem[]>, s =>
    Array.isArray(s) ? noRejected : s.outbox.filter(i => i.status === "rejected"),
    (a, b) => a.length === b.length && a.every((v, i) => v === b[i]));
}
