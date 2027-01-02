import * as Tabs from "@radix-ui/react-tabs";
import { Dialog } from "../../ui/Dialog";
import { useRouter } from "../navigation";
import { useQuery } from "./common";
import { Appearance } from "./settings/Appearance";
import { Books } from "./settings/Books";
import { Business } from "./settings/Business";
import { Data } from "./settings/Data";
import { label } from "./settings/label";
import { Profile } from "./settings/Profile";
import { Security } from "./settings/Security";
const tabs = ["profile", "business", "security", "books", "data", "appearance"] as const;
export default function SettingsPage({ returnTo = "/overview" }: { returnTo?: string }) {
  const router = useRouter(),
    { params, set } = useQuery(),
    selected = params.get("tab") ?? "profile",
    tab = tabs.includes(selected as (typeof tabs)[number]) ? selected : "profile";
  return (
    <Dialog
      title="Settings"
      size="xl"
      open
      onOpenChange={open => {
        if (!open) router.navigate(returnTo, true);
      }}
    >
      <Tabs.Root value={tab} onValueChange={tab => set({ tab })} className="settings-layout">
        <Tabs.List aria-label="Settings sections" className="settings-tabs">
          {tabs.map(t => (
            <Tabs.Trigger key={t} value={t}>
              {label(t)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.map(t => (
          <Tabs.Content key={t} value={t} className="settings-content">
            <h3>{label(t)}</h3>
            {t === "profile" ? (
              <Profile />
            ) : t === "business" ? (
              <Business />
            ) : t === "security" ? (
              <Security />
            ) : t === "books" ? (
              <Books />
            ) : t === "data" ? (
              <Data />
            ) : (
              <Appearance />
            )}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </Dialog>
  );
}
