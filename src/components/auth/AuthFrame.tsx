import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "../common/Wordmark";

export function AuthFrame({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  return <div className="auth-screen aq-auth">
    <div className="auth-frame">
      <header className="auth-frame__brand"><Wordmark /></header>
      <div className="auth-frame__content">
        {onBack && <button type="button" className="aq-auth__back" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to home
        </button>}
        {children}
      </div>
    </div>
  </div>;
}
