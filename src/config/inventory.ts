/** Deploy with the inventory database migrations verified on the target environment. */
export const inventoryEnabled = import.meta.env.VITE_ENABLE_INVENTORY === 'true';
