// Layout of the privacy policy and the terms of use (docs/0012-legal-pages.md, design: docs/design/legal/).
import type { ReactNode } from "react";
import { SiteFooter, SiteHeader } from "@/components/site-frame";

// Text styles for the page body, set once here instead of on every element.
const PROSE = [
  "[&_h1]:text-[30px] [&_h1]:font-semibold [&_h1]:leading-tight [&_h1]:tracking-tight",
  "[&_h2]:mt-10 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight",
  "[&_h3]:mt-6 [&_h3]:text-[15px] [&_h3]:font-semibold",
  "[&_p]:mt-3 [&_ul]:mt-3 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5",
  "[&_a]:font-medium [&_a]:text-zinc-900 [&_a]:underline [&_a]:underline-offset-2",
  "[&_code]:rounded [&_code]:bg-[#F4F4F2] [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[14px]",
].join(" ");

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-zinc-900">
      <SiteHeader />
      <main className={`mx-auto w-full max-w-[680px] px-5 pb-12 pt-10 text-[16px] leading-relaxed text-zinc-800 sm:px-8 sm:pt-14 ${PROSE}`}>{children}</main>
      <div className="mt-auto border-t border-[#EBEBE9]">
        <SiteFooter />
      </div>
    </div>
  );
}
