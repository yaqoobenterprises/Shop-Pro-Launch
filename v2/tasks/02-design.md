# UI kit implementation plan

Implement only the Vite/React scaffold, token layer, checked integer-paisa helpers, reusable prop-driven components and `/dev/ui` catalog. No business screens, fetching or Supabase client. Keep all changes under v2 except the explicitly authorized v2 workflow update. Preserve existing migrations and financial tests.

Use Radix Dialog/Popover/DropdownMenu/Tabs and cmdk for focus/keyboard behavior, TanStack Table/Virtual above 200 rows, self-hosted Onest, and custom SVG charts. Use exact DESIGN.md tokens with system/light/dark themes and reduced-motion support. The catalog exposes seven states and a theme selector with realistic amounts, chart summaries and empty states. CSS is authored from the design values rather than prototype overrides.

Acceptance: strict TypeScript including unchecked index access; integer/BigInt money tests and required UI behavior regressions; source token checker with failure fixtures; production initial-JS gzip size check; four committed full-page Playwright images; serious/critical axe failures block shots; CI runs the requested gates. Review screenshots locally before pushing a draft PR. Record impractical design values rather than changing them.
