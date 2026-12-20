import { DialogPanel, type DialogProps } from "./Dialog";
export function Drawer({
  size = "md",
  ...props
}: Omit<DialogProps, "size"> & { size?: "md" | "lg" }) {
  return <DialogPanel {...props} className={`drawer-panel ${size}`} />;
}
