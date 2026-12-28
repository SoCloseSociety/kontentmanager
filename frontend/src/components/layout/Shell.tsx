import { motion } from "framer-motion";
import { type ReactNode, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

import { ImportWatcher } from "./ImportWatcher";
import { ThemeSync } from "./ThemeSync";
import { TopBar } from "./TopBar";

export function Shell({ children }: { children: ReactNode }) {
  const { pathname, hash, key } = useLocation();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!hash) {
      main.current?.scrollTo(0, 0);
      return;
    }
    // The target page is loaded on demand, so its section may not exist yet. The key makes a second click
    // on the same link scroll again.
    let tries = 0;
    const timer = setInterval(() => {
      const section = document.getElementById(hash.slice(1));
      section?.scrollIntoView({ block: "start" });
      if (section || ++tries > 12) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [pathname, hash, key]);

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-bg-void">
      <ThemeSync />
      <ImportWatcher />
      <TopBar />
      <main ref={main} className="relative min-h-0 flex-1 overflow-y-auto">
        {/* Keyed by route so each navigation gets a quick, light fade-in. */}
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 0.61, 0.36, 1] }}
          className="mx-auto w-full max-w-7xl p-4 sm:p-6"
        >
          {children}
        </motion.div>
      </main>
    </div>
  );
}
