"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Links inside this area open in a pop-up window. When that window is closed the page behind reloads its data,
 * keeping the opened blocks and the scroll position. Ctrl / Shift / middle click behave as usual.
 */
export function PopupArea({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearInterval(t)), []);

  const open = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const href = (e.target as HTMLElement).closest("a")?.getAttribute("href");
    if (!href?.startsWith("/")) return;
    const w = window.open(href, "_blank", "popup,width=1280,height=860");
    if (!w) return; // pop-ups blocked: the link opens here as before
    e.preventDefault();
    const timer = window.setInterval(() => {
      if (!w.closed) return;
      window.clearInterval(timer);
      router.refresh();
      // a save can take a few seconds to reach every server: read once more
      window.setTimeout(() => router.refresh(), 4000);
    }, 500);
    timers.current.push(timer);
  };

  return <div onClickCapture={open}>{children}</div>;
}
