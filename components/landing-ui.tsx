import type { ReactNode } from "react";

export const GITHUB_URL = "https://github.com/Zapdev-labs/pyrite";

export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path d="M12 2.5 21 8v8l-9 5.5L3 16V8l9-5.5Z" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 2.5v8.3m0 0L3 8m9 2.8L21 8m-9 2.8v10.7" stroke="currentColor" strokeWidth="1.2" />
      <path d="M12 10.8 21 8v8l-9 5.5V10.8Z" fill="currentColor" />
    </svg>
  );
}

export function SiteNav() {
  return (
    <header className="nav">
      <a className="brand" href="#top">
        <BrandMark />
        <span className="brand-name">Pyrite</span>
        <span className="brand-by">by Zapdev Labs</span>
      </a>
      <nav className="nav-links" aria-label="Primary">
        <a href="#how">How it works</a>
        <a href="#traps">Trap library</a>
        <a href="#anatomy">Anatomy</a>
        <a href="#faq">FAQ</a>
      </nav>
      <div className="nav-right">
        <a className="nav-gh" href={GITHUB_URL} target="_blank" rel="noreferrer">
          GitHub
        </a>
        <Button href="/app" tone="outline">
          Open console
        </Button>
      </div>
    </header>
  );
}

export function Button({
  href,
  tone = "solid",
  children,
  external,
}: {
  href: string;
  tone?: "solid" | "accent" | "ghost" | "outline" | "link";
  children: ReactNode;
  external?: boolean;
}) {
  return (
    <a
      className="btn"
      data-tone={tone}
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
    >
      {children}
    </a>
  );
}

export function Badge({
  tone = "quiet",
  children,
}: {
  tone?: "accent" | "quiet" | "green" | "outline";
  children: ReactNode;
}) {
  return (
    <span className="badge" data-tone={tone}>
      {children}
    </span>
  );
}

export function Metric({
  value,
  label,
  tone = "accent",
}: {
  value: string;
  label: string;
  tone?: "accent" | "ink" | "green";
}) {
  return (
    <div className="metric" data-tone={tone}>
      <div className="metric-v">{value}</div>
      <div className="metric-l">{label}</div>
    </div>
  );
}

export function StepItem({
  number,
  title,
  body,
}: {
  number: string;
  title: string;
  body: string;
}) {
  return (
    <div className="step">
      <div className="step-num">{number}</div>
      <h3 className="step-title">{title}</h3>
      <p className="step-body">{body}</p>
    </div>
  );
}

export function TrapCard({
  index,
  tag,
  title,
  body,
}: {
  index: string;
  tag: string;
  title: string;
  body: string;
}) {
  return (
    <article className="trap">
      <div className="trap-top">
        <span className="trap-num">{index}</span>
        <span className="trap-tag">{tag}</span>
      </div>
      <h3 className="trap-title">{title}</h3>
      <p className="trap-body">{body}</p>
    </article>
  );
}

export function SignalRow({ channel, code }: { channel: string; code: string }) {
  return (
    <div className="sig">
      <div className="sig-ch">{channel}</div>
      <code className="sig-code">{code}</code>
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="foot">
      <span>© 2026 Zapdev Labs, Kansas. Pyrite is an open experiment; not affiliated with Artex.</span>
      <div className="foot-links">
        <a href={GITHUB_URL} target="_blank" rel="noreferrer">
          GitHub
        </a>
        <a href="https://zapdev.link" target="_blank" rel="noreferrer">
          Zapdev Labs
        </a>
        <a href="/app">Console</a>
      </div>
    </footer>
  );
}
