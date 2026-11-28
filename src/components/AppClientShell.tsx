"use client";

import React, { useState } from "react";
import { AuthView } from "@/components/AuthView";
import { DashboardWorkspace } from "@/components/DashboardWorkspace";
import type { AppUser, ServerCapabilities } from "@/types/app";

interface AppClientShellProps {
  initialUser: AppUser | null;
  initialCapabilities: ServerCapabilities | null;
}

export function AppClientShell({
  initialUser,
  initialCapabilities,
}: AppClientShellProps) {
  const [user, setUser] = useState<AppUser | null>(initialUser);
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(
    initialCapabilities
  );

  async function handleAuthenticated() {
    const res = await fetch("/api/auth/me");
    if (res.ok) {
      const data = await res.json();
      setUser(data.user || null);
      setCapabilities(data.capabilities || null);
    }
  }

  function handleLoggedOut() {
    document.documentElement.classList.remove("dark");
    setUser(null);
  }

  if (!user) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  return (
    <DashboardWorkspace
      initialUser={user}
      initialCapabilities={capabilities}
      onLoggedOut={handleLoggedOut}
    />
  );
}
