import { useEffect, useState } from "react";
import { getHealth } from "./lib/api";

export default function App() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getHealth()
      .then(setHealth)
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center gap-2 p-4">
      <h1 className="text-xl font-semibold">Figure Composer</h1>
      <p className="text-sm text-zinc-400">Phase 0 scaffold</p>
      {health && (
        <p className="text-sm text-emerald-400">
          Backend status: {health.status}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-400">Backend unreachable: {error}</p>
      )}
    </div>
  );
}
