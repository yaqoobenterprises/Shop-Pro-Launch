import { ChevronsUpDown } from "lucide-react";
import { useBusiness, useOrg, useSession } from "../../data/hooks";
import { Menu } from "../../ui/Menu";
import { SyncIndicator } from "../SyncIndicator";

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0])
    .join("")
    .toUpperCase() || "?";

type Props = {
  /** Remembers the page a menu was opened on, so that focus goes to the new page's title if the choice changed it. */
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  go: (path: string) => void;
  onReview?: (id: string) => void;
};

/** The business name, which opens the list of businesses, and whether the books are synced. */
export function BusinessHeader({ onOpenChange, onCloseAutoFocus, go, onReview }: Props) {
  const session = useSession(),
    business = useBusiness(),
    org = useOrg();
  return (
    <div className="business-header">
      <Menu
        onOpenChange={onOpenChange}
        onCloseAutoFocus={onCloseAutoFocus}
        trigger={
          <button type="button" className="business-button" aria-label="Switch business" disabled={!session}>
            <strong>{business?.name ?? "Your business"}</strong>
            <ChevronsUpDown />
          </button>
        }
        items={[
          ...org.businesses.map(b => ({
            label: b.name,
            disabled: b.id === org.selected,
            onSelect: () => {
              org.select(b.id);
            },
          })),
          { label: "New business", onSelect: () => go("/setup") },
        ]}
      />
      <SyncIndicator onReview={onReview} />
    </div>
  );
}

/** The sidebar shows the business as a card: its initials, its name and whether the books are synced. */
export function BusinessCard(props: Props) {
  const business = useBusiness();
  return (
    <div className="biz">
      <span className="biz-tile" aria-hidden="true">
        {initials(business?.name ?? "")}
      </span>
      <BusinessHeader {...props} />
    </div>
  );
}
