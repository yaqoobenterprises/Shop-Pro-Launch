import {
  Home,
  Plus,
  List,
  Users,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  BookOpen,
  BookText,
  Network,
  TrendingUp,
  Scale,
  Settings,
} from "lucide-react";
import { Link, useRoute } from "../navigation";
import { pages } from "../router";

/** One icon per page, in the order of `pages`. */
const icons = [
  Home,
  Plus,
  List,
  Users,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  BookText,
  BookOpen,
  Network,
  TrendingUp,
  Scale,
  Settings,
];

/** The links to every page, with the open balances beside Receivables and Payables. In the sidebar, and in the drawer on a phone. */
export function Navigation({
  counts,
  onNavigate,
}: {
  counts: Record<string, number>;
  onNavigate: () => void;
}) {
  const route = useRoute();
  return (
    <nav className="side-nav" aria-label="Main navigation">
      {["Daily", "Books", "Results", ""].map(group => (
        <div className="nav-group" key={group}>
          {group && <div className="nav-label">{group}</div>}
          {pages.map(([path, label, g], index) => {
            if (g !== group) return null;
            const Icon = icons[index]!;
            return (
              <Link
                key={path}
                href={`/${path}`}
                onClick={onNavigate}
                className="nav-link"
                aria-current={route.path === `/${path}` ? "page" : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
                {counts[path] ? (
                  <span className="count" aria-label={`${counts[path]} open`}>
                    {counts[path]}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
