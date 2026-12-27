import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { ImportWatcher } from "./ImportWatcher";
import { Sidebar } from "./Sidebar";

export function Shell({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-void">
      <Sidebar />
      <ImportWatcher />
      <main className="relative flex-1 overflow-y-auto">
        <div
          className="pointer-events-none absolute inset-0 -z-0 opacity-40"
          style={{ background: "var(--gradient-glow)" }}
        />
        {/* Keyed by route so each navigation gets a quick, light fade-in. */}
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 mx-auto w-full max-w-6xl p-8"
        >
          {children}
        </motion.div>
      </main>
    </div>
  );
}
