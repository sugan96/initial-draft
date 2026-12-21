"use client";

// Loading indicators (docs/0010-google-drive.md decision 9). An indicator shows only when a wait passes 150 ms,
// so fast local folders do not flicker, and once shown it stays at least 400 ms, so it does not flash.
import { type ComponentProps, type CSSProperties, useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signIn } from "@/app/storage/google";

const SHOW_AFTER_MS = 150;
const SHOW_AT_LEAST_MS = 400;

/** True while an indicator for `busy` should show. `initial`: it is already on screen when this mounts. */
export function useShown(busy: boolean, initial = false): boolean {
  const [shown, setShown] = useState(initial);
  const since = useRef(0); // when it was shown; 0 when it was on screen before this mounted
  useEffect(() => {
    if (busy === shown) return;
    const wait = busy ? SHOW_AFTER_MS : Math.max(0, SHOW_AT_LEAST_MS - (Date.now() - since.current));
    const t = window.setTimeout(() => {
      since.current = Date.now();
      setShown(busy);
    }, wait);
    return () => window.clearTimeout(t);
  }, [busy, shown]);
  return shown;
}

/** A skeleton bar. It pulses softly, and stays still with "reduce motion". */
export function Bar({ className = "", color = "bg-[#EDEDEB]", style }: { className?: string; color?: string; style?: CSSProperties }) {
  return <div aria-hidden className={`animate-pulse rounded-[3px] motion-reduce:animate-none ${color} ${className}`} style={style} />;
}

export function Spinner({ className = "size-4" }: { className?: string }) {
  return <LoaderCircle aria-hidden className={`animate-spin motion-reduce:animate-none ${className}`} />;
}

/** Text for screen readers only, inside a region with aria-busy. */
export const Hidden = ({ children }: { children: string }) => <span className="sr-only">{children}</span>;

type BusyProps = Omit<ComponentProps<typeof Button>, "onClick"> & {
  /** Set by the caller; else the button is busy while the promise `onClick` returns is pending. */
  busy?: boolean;
  busyText: string;
  onClick?: () => unknown;
};

/** A button for a network action: disabled at once when pressed, and a spinner with `busyText` after 150 ms. */
export function BusyButton({ busy, busyText, onClick, disabled, children, ...rest }: BusyProps) {
  const [own, setOwn] = useState(false);
  const active = busy ?? own;
  const shown = useShown(active);
  useEffect(() => {
    // Back from another page (Google sign-in), the browser may restore this page as it was left.
    const reset = (e: PageTransitionEvent) => e.persisted && setOwn(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  const click = () => {
    const r = onClick?.();
    if (r instanceof Promise) {
      setOwn(true);
      r.finally(() => setOwn(false)).catch(() => {});
    }
  };
  return (
    <Button {...rest} disabled={disabled || active || shown} aria-busy={active || undefined} onClick={click}>
      {shown ? <><Spinner />{busyText}</> : children}
    </Button>
  );
}

/** "Connect Google Drive" and "Reconnect": a page navigation to Google, which takes a moment. */
export function SignInButton(props: Omit<BusyProps, "busyText" | "onClick" | "busy">) {
  return <BusyButton busyText="Connecting…" onClick={() => (signIn(), new Promise(() => {}))} {...props} />;
}
