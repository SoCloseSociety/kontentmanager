import React from "react";
import ReactDOM from "react-dom/client";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";

import "./styles/sonar-dark.css";
import { App } from "./App";
import { toast } from "@/lib/toast";

const queryClient = new QueryClient({
  // A failed action must never look like nothing happened, whichever page triggered it.
  mutationCache: new MutationCache({
    onError: (e) => toast.error(e instanceof Error ? e.message : "Action impossible"),
  }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>
);
