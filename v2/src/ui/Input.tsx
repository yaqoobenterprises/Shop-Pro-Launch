import type { InputHTMLAttributes, Ref } from "react";
import { Search } from "lucide-react";
export { Select } from "./Select";
export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input {...props} className={`input ${className}`} />;
}
/** A search box: magnifier icon, a placeholder that says what it searches, and the browser's clear button. */
export function SearchInput({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement>; placeholder: string }) {
  return (
    <span className={`search-input ${className}`}>
      <Search aria-hidden="true" />
      <input type="search" autoComplete="off" spellCheck={false} {...props} className="input" />
    </span>
  );
}
