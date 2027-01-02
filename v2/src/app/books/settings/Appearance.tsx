import { useTheme, type Theme } from "../../../lib/useTheme";
import { Segmented } from "../../../ui/Segmented";
import { label } from "./label";

/** Light, dark, or the same as the device. */
export function Appearance() {
  const { theme, setTheme } = useTheme();
  return (
    <Segmented
      label="Theme"
      value={theme}
      onValueChange={setTheme}
      options={["light", "dark", "system"].map(value => ({ value: value as Theme, label: label(value) }))}
    />
  );
}
