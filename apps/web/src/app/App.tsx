import { HealthResponse } from "@dz/shared";
import { useEffect, useState } from "react";

// Placeholder page until the router and layout land (E2-01).

type ApiState = "checking" | "available" | "unavailable";

const LABELS: Record<ApiState, string> = {
  checking: "verificando...",
  available: "disponível",
  unavailable: "indisponível",
};

const POLL_INTERVAL_MS = 5_000;

async function isApiAvailable(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch("/api/health", { signal });
    if (!response.ok) {
      return false;
    }
    return HealthResponse.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}

export function App() {
  const [apiState, setApiState] = useState<ApiState>("checking");

  useEffect(() => {
    const controller = new AbortController();

    const check = async () => {
      const available = await isApiAvailable(controller.signal);
      if (!controller.signal.aborted) {
        setApiState(available ? "available" : "unavailable");
      }
    };

    void check();
    const timer = setInterval(() => void check(), POLL_INTERVAL_MS);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);

  return (
    <main>
      <h1>District Zero</h1>
      <p role="status">API: {LABELS[apiState]}</p>
    </main>
  );
}
