import * as Tabs from "@radix-ui/react-tabs";
export function Segmented<T extends string>({
  value,
  options,
  onValueChange,
  label,
  disabled,
}: {
  value: T;
  options: { value: T; label: string }[];
  onValueChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Tabs.Root
      value={String(options.findIndex((o) => o.value === value))}
      onValueChange={(v) => {
        const option = options[Number(v)];
        if (option) onValueChange(option.value);
      }}
    >
      <Tabs.List className="segmented" aria-label={label}>
        {options.map((o, i) => (
          <Tabs.Trigger
            key={o.value}
            value={String(i)}
            className="segment"
            disabled={disabled}
          >
            {o.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {options.map((o, i) => (
        <Tabs.Content
          forceMount
          key={o.value}
          value={String(i)}
          className="sr-only"
          tabIndex={-1}
          aria-hidden={value !== o.value}
        >
          {o.label}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
