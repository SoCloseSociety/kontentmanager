import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { CommandPalette } from "@/components/commandPalette/CommandPalette";
import { Shell } from "@/components/layout/Shell";
import { Toaster } from "@/components/ui/Toaster";
import { CardLibrary } from "@/pages/CardLibrary";
import { Cards } from "@/pages/Cards";
import { Clients } from "@/pages/Clients";
import { Compression } from "@/pages/Compression";
import { Dashboard } from "@/pages/Dashboard";
import { Library } from "@/pages/Library";
import { Logs } from "@/pages/Logs";
import { ManualTriage } from "@/pages/ManualTriage";
import { ProjectDetail } from "@/pages/ProjectDetail";
import { Projects } from "@/pages/Projects";
import { Settings } from "@/pages/Settings";

export function App() {
  return (
    <BrowserRouter>
      <Shell>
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
      </Shell>
      <CommandPalette />
      <Toaster />
    </BrowserRouter>
  );
}
