import React from "react";
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, Check } from "lucide-react";

import { Wordmark } from "../common/Wordmark";
import { APP_NAME } from "../../config/app";

interface AuthFrameProps {
  children: React.ReactNode;
  onBack?: () => void;
}

export const AuthFrame: React.FC<AuthFrameProps> = ({ children, onBack }) => (
  <div className="auth-screen aq-auth">
    <aside className="aq-auth__story" aria-label={APP_NAME}>
      <div className="aq-auth__story-inner">
        <div className="aq-auth__brand">
          <Wordmark />
        </div>
        <div className="aq-auth__story-copy">
          <div className="auth-cashbook" aria-hidden="true">
            <div className="auth-cashbook__binding" />
            <div className="auth-cashbook__paper">
              <span className="auth-cashbook__title">Cash Book <Check size={18} /></span>
              <div className="auth-cashbook__row"><ArrowDownLeft size={18} /><i /><b /></div>
              <div className="auth-cashbook__row"><ArrowUpRight size={18} /><i /><b /></div>
              <div className="auth-cashbook__row"><ArrowDownLeft size={18} /><i /><b /></div>
              <span className="auth-cashbook__rule" />
            </div>
          </div>
        </div>
      </div>
    </aside>
    <div className="aq-auth__main">
      <div className="aq-auth__main-inner">
        <div className={onBack ? "aq-auth__topbar aq-auth__topbar--back" : "aq-auth__topbar"}>
          <div className="aq-auth__mobile-brand">
            <Wordmark />
          </div>
          {onBack && (
            <button type="button" className="aq-auth__back" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" /> Back to home
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  </div>
);
