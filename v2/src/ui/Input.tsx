import type { InputHTMLAttributes, Ref } from "react";
export { Select } from "./Select";
export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input {...props} className={`input ${className}`} />;
}
