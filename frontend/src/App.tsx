import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { CommandPalette } from "@/components/commandPalette/CommandPalette";
import { Shell } from "@/components/layout/Shell";
import { Toaster } from "@/components/ui/Toaster";
import { Dashboard } from "@/pages/Dashboard";

const CardLibrary = lazy(() => import("@/pages/CardLibrary").then((m) => ({ default: m.CardLibrary })));
const Cards = lazy(() => import("@/pages/Cards").then((m) => ({ default: m.Cards })));
const Clients = lazy(() => import("@/pages/Clients").then((m) => ({ default: m.Clients })));
const Compression = lazy(() => import("@/pages/Compression").then((m) => ({ default: m.Compression })));
const Library = lazy(() => import("@/pages/Library").then((m) => ({ default: m.Library })));
const Logs = lazy(() => import("@/pages/Logs").then((m) => ({ default: m.Logs })));
const ManualTriage = lazy(() => import("@/pages/ManualTriage").then((m) => ({ default: m.ManualTriage })));
const ProjectDetail = lazy(() => import("@/pages/ProjectDetail").then((m) => ({ default: m.ProjectDetail })));
const Projects = lazy(() => import("@/pages/Projects").then((m) => ({ default: m.Projects })));
const Settings = lazy(() => import("@/pages/Settings").then((m) => ({ default: m.Settings })));

export function App() {
  return (
    <BrowserRouter>
      <Shell>
        <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/clients" element={<Clients />} />
          <Route path="/cards" element={<Cards />} />
          <Route path="/cards/:uuid" element={<CardLibrary />} />
          <Route path="/triage" element={<ManualTriage />} />
          <Route path="/library" element={<Library />} />
          <Route path="/compression" element={<Compression />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/logs" element={<Logs />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </Shell>
      <CommandPalette />
      <Toaster />
    </BrowserRouter>
  );
}
