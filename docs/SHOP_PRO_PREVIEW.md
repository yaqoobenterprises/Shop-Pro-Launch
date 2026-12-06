# Inventory preview

Use the latest verified preview URL in PR 131. Older full-accounting previews are superseded. The original sidebar and all original screens are retained, with Inventory as the only added destination.

The sample runs original demo screens and the real Inventory components/SQL using synthetic browser-memory records. It never connects real Supabase credentials or financial data. Reload resets sample stock. Auth/account tools remain sample-only. Build with npm run build:preview and verify with npm run test:preview. Deploy only the guarded static output to the dedicated shop-pro-preview project; never deploy this sample to the real application project.
