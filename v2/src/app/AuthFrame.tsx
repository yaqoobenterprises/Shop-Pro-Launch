import { useLayoutEffect, type ReactNode } from "react";
import { Brand } from "./Brand";
import { ThemeButton } from "./ThemeButton";
import { useRouter } from "./navigation";
export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();
  useLayoutEffect(() => {
    document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    router.restore();
  }, [router, title]);
  return (
    <main className="auth-layout">
      <section className="auth-panel" aria-labelledby="auth-title">
        <header className="auth-brand">
          <a className="auth-home" href="/welcome" aria-label="Shop Pro home">
            <Brand />
          </a>
          <ThemeButton />
        </header>
        <h1 id="auth-title" tabIndex={-1}>
          {title}
        </h1>
        {children}
      </section>
    </main>
  );
}
