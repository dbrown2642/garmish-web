"use client";

import { ConvexAuthProvider, useAuthActions } from "@convex-dev/auth/react";
import { ConvexReactClient, useConvexAuth } from "convex/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexAuthProvider client={convex}>
      <AnonymousSession>{children}</AnonymousSession>
    </ConvexAuthProvider>
  );
}

function AnonymousSession({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { signIn } = useAuthActions();
  const [state, setState] = useState<"ready" | "awaiting-auth" | "failed">("ready");
  const started = useRef(false);

  useEffect(() => {
    if (isLoading || isAuthenticated || state !== "ready" || started.current) return;
    started.current = true;
    void signIn("anonymous")
      .then(() => setState("awaiting-auth"))
      .catch(() => setState("failed"));
  }, [isLoading, isAuthenticated, signIn, state]);

  useEffect(() => {
    if (state !== "awaiting-auth" || isAuthenticated) return;
    const timeout = window.setTimeout(() => setState("failed"), 10000);
    return () => window.clearTimeout(timeout);
  }, [state, isAuthenticated]);

  if (isAuthenticated) return children;
  if (state === "failed") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-4">
        <p>Could not connect to the game service.</p>
        <button className="underline" onClick={() => { started.current = false; setState("ready"); }}>
          Retry
        </button>
      </main>
    );
  }
  return <p className="p-4 text-center">Connecting to game service...</p>;
}
