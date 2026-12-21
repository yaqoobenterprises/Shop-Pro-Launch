import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./Button";
export type DialogProps = {
  title: string;
  description?: string;
  trigger?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  size?: "md" | "xl";
  onCloseAutoFocus?: (event: Event) => void;
  /** Start in the first text field instead of the close button (search dialogs). */
  focusField?: boolean;
};
export function DialogPanel({
  title,
  description,
  trigger,
  children,
  footer,
  open,
  onOpenChange,
  className = "",
  onCloseAutoFocus,
  focusField,
}: Omit<DialogProps, "size"> & { className?: string }) {
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
      <Primitive.Portal>
        <Primitive.Overlay className="scrim" />
        <Primitive.Content
          className={`dialog-panel ${className}`}
          onCloseAutoFocus={onCloseAutoFocus}
          onOpenAutoFocus={(event) => {
            // Search dialogs start in their field, so typing works at once.
            if (!focusField) return;
            const field = (event.target as HTMLElement | null)?.querySelector<HTMLElement>(
              ".panel-body input:not([type=checkbox]):not([disabled]), .panel-body textarea",
            );
            if (field) {
              event.preventDefault();
              field.focus();
            }
          }}
        >
          <header className="panel-header row spread">
            <Primitive.Title asChild>
              <h2>{title}</h2>
            </Primitive.Title>
            <Primitive.Close asChild>
              <Button iconOnly aria-label="Close" variant="ghost">
                <X />
              </Button>
            </Primitive.Close>
          </header>
          <Primitive.Description
            className={description ? "meta panel-body" : "sr-only"}
          >
            {description ?? title}
          </Primitive.Description>
          <div className="panel-body">{children}</div>
          {footer && <footer className="panel-footer">{footer}</footer>}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
export function Dialog({ size = "md", ...props }: DialogProps) {
  return <DialogPanel {...props} className={size} />;
}
