// The header and footer of the home screen and the legal pages (docs/0005-ui-components.md, docs/0012-legal-pages.md).
import type { ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { AppMark } from "@/components/app-mark";
import { GitHubMark } from "@/components/github-mark";

export function SiteHeader() {
  return (
    <header className="border-b border-[#EBEBE9] bg-white">
      <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-4 px-4 sm:h-15 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <div className="flex size-7 items-center justify-center rounded-[7px] bg-zinc-900">
            <AppMark />
          </div>
          <span className="text-[15px] font-semibold tracking-tight">Initial Draft</span>
        </Link>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 text-[13px] text-zinc-600 sm:flex">
            <Lock aria-hidden className="size-[15px]" />
            Files stay in your own storage
          </div>
          <a
            href="https://github.com/sugan96/initial-draft"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Source code on GitHub"
            title="Source code on GitHub"
            className="flex size-9 items-center justify-center rounded-md text-zinc-600 hover:bg-accent hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <GitHubMark size={18} />
          </a>
        </div>
      </div>
    </header>
  );
}

// The legal links, at the bottom of the home screen and the legal pages. `children`: text above the links.
export function SiteFooter({ children }: { children?: ReactNode }) {
  const link = "rounded-sm underline-offset-2 hover:text-zinc-900 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
  return (
    <footer className="mt-auto">
      <div className="mx-auto flex max-w-[1120px] flex-col gap-3 px-4 py-6 text-[13px] leading-normal text-zinc-600 sm:px-8">
        {children}
        <nav aria-label="Legal" className="flex gap-5">
          <a href="/privacy" className={link}>Privacy policy</a>
          <a href="/terms" className={link}>Terms of use</a>
        </nav>
      </div>
    </footer>
  );
}
