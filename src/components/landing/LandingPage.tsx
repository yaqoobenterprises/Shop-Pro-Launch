import React, { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  BookOpenText,
  ArrowRight,
  Play,
  Loader2,
  LayoutDashboard,
  Moon,
  Sun,
} from "lucide-react";
import { useTheme } from "../../design-system/useTheme";
import type { ThemePreference } from "../../lib/theme";
import { useI18n } from "../../i18n";
import { Wordmark } from "../common/Wordmark";
import { APP_NAME } from "../../config/app";
import { LandingPreview } from "./LandingPreview";

export interface LandingPageProps {
  onOpenAuth: (initialMode?: "signIn" | "signUp") => void;
  onTryDemo: () => Promise<void> | void;
  focusOnReturn?: boolean;
}

const CAPABILITIES = [
  {
    icon: BookOpenText,
    title: "Entries",
    description: "Record income and expenses. Find any entry.",
  },
  {
    icon: LayoutDashboard,
    title: "Balances",
    description: "See cash, bank and wallet balances together.",
  },
  {
    icon: BarChart3,
    title: "Reports",
    description: "Choose a period. See what came in and went out.",
  },
] as const;

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenAuth, onTryDemo, focusOnReturn = false }) => {
  const { t } = useI18n();
  const [theme, setTheme] = useTheme();
  const demoOpening = useRef(false);
  const [isDemoLoading, setIsDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusOnReturn) headingRef.current?.focus();
  }, [focusOnReturn]);

  const platformRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nodes = platformRef.current?.querySelectorAll(".reference-reveal");
    if (!nodes || typeof IntersectionObserver === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add("is-revealed"); observer.unobserve(entry.target); }
    }), { threshold: .15 });
    nodes.forEach(node => { node.classList.add("will-reveal"); observer.observe(node); });
    return () => { observer.disconnect(); nodes.forEach(node => node.classList.remove("will-reveal")); };
  }, []);
  const toggleTheme = () => {
    const next: ThemePreference = theme === "dark" ? "light" : "dark";
    setTheme(next);
  };

  const openDemo = async () => {
    if (demoOpening.current) return;
    demoOpening.current = true;
    setDemoError(null);
    setIsDemoLoading(true);
    try {
      await onTryDemo();
    } catch {
      setDemoError("The demo could not open. Please try again.");
    } finally {
      demoOpening.current = false;
      setIsDemoLoading(false);
    }
  };

  return (
    <div className="shop-landing-page aq-landing reference-public" id="top">
      <a href="#main-content" className="aq-landing__skip">Skip to content</a>

      <header className="aq-landing__header">
        <div className="aq-landing__nav aq-landing__container">
          <a href="#top" className="aq-landing__brand" aria-label={`${APP_NAME} home`}>
            <Wordmark />
          </a>

          <div className="aq-landing__nav-actions">
            <button
              type="button"
              className="aq-landing__theme"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            </button>
            <button type="button" className="aq-landing__signin" onClick={() => onOpenAuth("signIn")}>
              {t("landing.signIn")}
            </button>
            <button type="button" className="aq-landing__button aq-landing__button--primary aq-landing__nav-cta" onClick={() => onOpenAuth("signUp")}>
              Create account
            </button>
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className="aq-landing__hero" aria-labelledby="landing-title">
          <div className="aq-landing__container aq-landing__hero-grid">
            <div className="aq-landing__hero-content">
              <h1 id="landing-title" ref={headingRef} tabIndex={-1}><span><b>Your shop.</b></span><span><b>In clear view.</b></span></h1>
              <div className="aq-landing__hero-actions">
                <button type="button" className="aq-landing__button aq-landing__button--primary" onClick={() => onOpenAuth("signUp")}>
                  Create account <ArrowRight size={17} aria-hidden="true" />
                </button>
                <button type="button" className="aq-landing__button aq-landing__button--secondary" onClick={() => void openDemo()} disabled={isDemoLoading} aria-busy={isDemoLoading}>
                  {isDemoLoading ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                  {isDemoLoading ? "Opening demo…" : "Try demo"}
                </button>
              </div>
              {demoError && <p role="alert" className="aq-landing__error">{demoError}</p>}
            </div>
            <div className="aq-landing__preview-wrap">
              <LandingPreview />
            </div>
          </div>
        </section>

        <section ref={platformRef} className="aq-landing__platform" id="platform" aria-labelledby="platform-title">
          <div className="aq-landing__container">
            <div className="aq-landing__section-head reference-reveal">
              <h2 id="platform-title">A place for the day’s numbers.</h2>
            </div>
            <div className="aq-landing__features">
              {CAPABILITIES.map(({ icon: Icon, title, description }) => (
                <article className="aq-landing__feature reference-reveal" key={title}>
                  <span className="aq-landing__feature-icon"><Icon size={21} strokeWidth={1.75} aria-hidden="true" /></span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer className="aq-landing__footer aq-landing__container">
        <a href="#top" aria-label={APP_NAME + " home"}><Wordmark /></a>
        <button type="button" className="aq-landing__signin" onClick={() => onOpenAuth("signIn")}>{t("landing.signIn")}</button>
      </footer>
    </div>
  );
};
