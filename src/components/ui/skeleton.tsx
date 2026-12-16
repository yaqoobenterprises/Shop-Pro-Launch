// Adapted from shadcn/ui (MIT), new-york registry.
import { cn } from "@/lib/utils"
import { useDelayedLoading } from "../../hooks/useDelayedLoading"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const visible = useDelayedLoading(true)
  return (
    <div
      className={cn("rounded-md bg-primary/10", className)}
      {...props}
      style={{ ...props.style, visibility: visible ? "visible" : "hidden" }}
    />
  )
}

export { Skeleton }
