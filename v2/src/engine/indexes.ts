import type { Entry, Line } from "./types";
import { safe } from "./math";

export function position(
  e: Pick<Entry, "date" | "no" | "created_at" | "id">,
): string {
  return `${e.date}|${e.no === null ? "~" + String(Date.parse(e.created_at)).padStart(16, "0") : String(e.no).padStart(16, "0")}|${e.id}`;
}
export function compare(a: Entry, b: Entry): number {
  const x = position(a),
    y = position(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
interface Sum {
  dr: bigint;
  cr: bigint;
  qty: bigint;
  last?: Line;
}
const empty = (): Sum => ({ dr: 0n, cr: 0n, qty: 0n });
function add(a: Sum, b: Sum): Sum {
  return {
    dr: a.dr + b.dr,
    cr: a.cr + b.cr,
    qty: a.qty + b.qty,
    last: b.last ?? a.last,
  };
}
function own(l: Line): Sum {
  return {
    dr: BigInt(safe(l.debit)),
    cr: BigInt(safe(l.credit)),
    qty: BigInt(safe(l.qtyMilli ?? 0)),
    last: (l.qtyMilli ?? 0) > 0 && l.debit > 0 ? l : undefined,
  };
}
interface Node {
  key: string;
  priority: number;
  line: Line;
  left?: Node;
  right?: Node;
  sum: Sum;
}
function priority(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++)
    h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}
function node(
  key: string,
  line: Line,
  left?: Node,
  right?: Node,
  p = priority(key),
): Node {
  return {
    key,
    line,
    left,
    right,
    priority: p,
    sum: add(add(left?.sum ?? empty(), own(line)), right?.sum ?? empty()),
  };
}
function merge(a?: Node, b?: Node): Node | undefined {
  if (!a) return b;
  if (!b) return a;
  return a.priority < b.priority
    ? node(a.key, a.line, a.left, merge(a.right, b), a.priority)
    : node(b.key, b.line, merge(a, b.left), b.right, b.priority);
}
function insert(root: Node | undefined, key: string, l: Line): Node {
  if (!root) return node(key, l);
  if (key === root.key)
    return node(key, l, root.left, root.right, root.priority);
  if (key < root.key) {
    const left = insert(root.left, key, l);
    if (left.priority < root.priority)
      return node(
        left.key,
        left.line,
        left.left,
        node(root.key, root.line, left.right, root.right, root.priority),
        left.priority,
      );
    return node(root.key, root.line, left, root.right, root.priority);
  }
  const right = insert(root.right, key, l);
  if (right.priority < root.priority)
    return node(
      right.key,
      right.line,
      node(root.key, root.line, root.left, right.left, root.priority),
      right.right,
      right.priority,
    );
  return node(root.key, root.line, root.left, right, root.priority);
}
function remove(root: Node | undefined, key: string): Node | undefined {
  if (!root) return undefined;
  if (key === root.key) return merge(root.left, root.right);
  return key < root.key
    ? node(
        root.key,
        root.line,
        remove(root.left, key),
        root.right,
        root.priority,
      )
    : node(
        root.key,
        root.line,
        root.left,
        remove(root.right, key),
        root.priority,
      );
}
function prefix(root: Node | undefined, before: string): Sum {
  if (!root) return empty();
  if (root.key >= before) return prefix(root.left, before);
  return add(
    add(root.left?.sum ?? empty(), own(root.line)),
    prefix(root.right, before),
  );
}
function rows(root: Node | undefined, result: Line[]): Line[] {
  if (root) {
    rows(root.left, result);
    result.push(root.line);
    rows(root.right, result);
  }
  return result;
}
/** Persistent augmented treaps: prefix balances O(log n), rollback restores root pointers. */
export class LineIndexes {
  private roots = new Map<string, Node | undefined>();
  private undo?: Map<string, Node | undefined>;
  /** The trees are never changed in place, so a copy only needs its own list of roots. */
  fork(): LineIndexes {
    const copy = new LineIndexes();
    copy.roots = new Map(this.roots);
    return copy;
  }
  begin() {
    this.undo = new Map();
  }
  commit() {
    this.undo = undefined;
  }
  rollback() {
    for (const [key, root] of this.undo ?? []) this.roots.set(key, root);
    this.undo = undefined;
  }
  private change(
    key: string,
    transform: (root: Node | undefined) => Node | undefined,
  ) {
    if (this.undo && !this.undo.has(key))
      this.undo.set(key, this.roots.get(key));
    this.roots.set(key, transform(this.roots.get(key)));
  }
  keys(l: Line) {
    return [
      `a:${l.account_id}`,
      ...(l.person_id ? [`p:${l.account_id}:${l.person_id}`] : []),
      ...(l.item_id ? [`i:${l.item_id}`] : []),
    ];
  }
  put(e: Entry, l: Line) {
    const key = `${position(e)}|${String(l.id).padStart(16, "0")}`;
    for (const index of this.keys(l))
      this.change(index, (r) => insert(r, key, l));
  }
  delete(e: Entry, l: Line) {
    const key = `${position(e)}|${String(l.id).padStart(16, "0")}`;
    for (const index of this.keys(l)) this.change(index, (r) => remove(r, key));
  }
  sum(key: string, before = "\uffff") {
    const s = prefix(this.roots.get(key), before);
    return {
      debit: safe(s.dr),
      credit: safe(s.cr),
      qtyMilli: safe(s.qty),
      value: safe(s.dr - s.cr),
      last: s.last,
    };
  }
  rows(key: string): Line[] {
    return rows(this.roots.get(key), []);
  }
}
