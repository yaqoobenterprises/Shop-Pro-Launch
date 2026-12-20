import type { InputHTMLAttributes } from "react";
export { Select } from "./Select";
export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`input ${className}`} />;
}
