import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ApiError } from "./api";
import "./index.css";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, gcTime: 120_000, refetchOnWindowFocus: false, retry: (n, e) => n < 1 && e instanceof ApiError && (e.status === 0 || e.status === 429), retryDelay: 1200 } } });
createRoot(document.getElementById("root")!).render(<StrictMode><QueryClientProvider client={client}><App /></QueryClientProvider></StrictMode>);
