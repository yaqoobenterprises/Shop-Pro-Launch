# Shop Pro design

The workspace uses Inter with tabular numbers, cool surfaces and a restrained indigo focus and action color. Light is the default. Explicit dark preference is stored on the device and applied before the application paints. Mixed-script names and notes keep their original content and direction.

## Foundation

- Edit `src/design-system/tokens.json`. Run `npm run tokens:generate` to update semantic CSS, prepaint CSS and the asset hash manifest. Inter is self-hosted under its SIL Open Font License.
- Skin shared controls with semantic foreground, surface, border and state tokens. Use the compact size for desktop register tools and full-sized targets for primary phone actions.
- Use `WorkspaceFrame`, `WorkspacePageHeader` and the shared stylesheet entry. The workspace has one main scroll region, with bounded scrolling for conversations, tables and dialogs. Public pages use document scrolling.
- Use the shared financial summary, register and receipt components. Keep copy direct and put current balances, scoped operating results and inventory obligations in separately labeled regions.
- Show exact amounts and honest states from the service. Keep loading, unavailable, empty, queued and posted states distinct.
- Use short purposeful transitions from the motion tokens. Honor reduced motion and retain keyboard access and focus return in overlays.
- Compare sparse and dense data before choosing a chart. One active bucket uses a compact comparison with exact values. Larger trends support keyboard exploration and an exact-value table.

The [screen matrix](docs/WORKSPACE_MATRIX.md) describes live and staged screens. [Design history](docs/design/README.md) records earlier iterations.
