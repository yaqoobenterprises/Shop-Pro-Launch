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
          <h2>Your shop.<br />In good order.</h2>
          <p>Cashbook, accounts and reports. Together.</p>
          <div className="auth-cashbook" aria-hidden="true">
            <div className="auth-cashbook__binding" />
            <div className="auth-cashbook__paper">
              <span className="auth-cashbook__title">Cashbook <Check size={18} /></span>
              <div className="auth-cashbook__row"><ArrowDownLeft size={18} /><i /><b /></div>
              <div className="auth-cashbook__row"><ArrowUpRight size={18} /><i /><b /></div>
              <div className="auth-cashbook__row"><ArrowDownLeft size={18} /><i /><b /></div>
              <span className="auth-cashbook__rule" />
            </div>
          </div>
        </div>
        <span className="aq-auth__preview-note">{APP_NAME}</span>
      </div>
    </aside>
    <div className="aq-auth__main">
      <div className="aq-auth__mobile-brand">
        <Wordmark />
      </div>
      <div className="aq-auth__main-inner">
        {onBack && (
          <button type="button" className="aq-auth__back" onClick={onBack}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to home
          </button>
        )}
        {children}
      </div>
      <div className="aq-auth__main-footer">{APP_NAME}</div>
    </div>
  </div>
);
