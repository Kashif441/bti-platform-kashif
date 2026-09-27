"use client";

import { useCallback, useEffect, useState } from "react";
import AlertCard from "@/components/AlertCard";
import { apiFetch } from "@/lib/api";
import type { Alert, AlertList } from "@/lib/types";

const POLL_MS = 15_000;
const BASE_DEPARTMENTS = ["Finance", "HR", "Development"];

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [status, setStatus] = useState("");
  const [department, setDepartment] = useState("");
  const [knownDepartments, setKnownDepartments] = useState<string[]>(BASE_DEPARTMENTS);
  const [actingAs, setActingAs] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  // Remember which user is acknowledging (used for the audit trail).
  useEffect(() => {
    try {
      setActingAs(window.localStorage.getItem("bti_user_id") ?? "");
    } catch {
      /* storage unavailable */
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<AlertList>("/api/v1/alerts", { params: { status, department } });
      setAlerts(data.items);
      setKnownDepartments((prev) => Array.from(new Set([...prev, ...data.items.map((a) => a.department).filter((d): d is string => !!d)])));
      setError(null);
      setUpdatedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load alerts");
    } finally {
      setLoading(false);
    }
  }, [status, department]);

  useEffect(() => {
    setLoading(true);
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function acknowledge(alertId: number, note: string) {
    const userId = actingAs.trim() ? Number(actingAs) : null;
    if (actingAs.trim() && !Number.isInteger(userId)) throw new Error("'Acting as' must be a numeric user ID");
    await apiFetch(`/api/v1/alerts/${alertId}/acknowledge`, {
      method: "POST",
      body: JSON.stringify({ note: note || null, acknowledged_by: userId }),
    });
    await load();
  }

  function saveActingAs(value: string) {
    setActingAs(value);
    try {
      window.localStorage.setItem("bti_user_id", value);
    } catch {
      /* storage unavailable */
    }
  }

  const open = alerts.filter((a) => a.status !== "acknowledged").length;

  return (
    <main className="mx-auto max-w-5xl bg-gray-50 p-4 text-gray-900 sm:p-8" style={{ minHeight: "100vh" }}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Smart Alert Hub</h1>
          <p className="text-sm text-gray-600">
            {open} open alert{open === 1 ? "" : "s"} &middot; auto-refreshes every 15s
            {updatedAt && ` (last update ${updatedAt.toLocaleTimeString()})`}
          </p>
        </div>
        <button onClick={load} className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-100">
          Refresh
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-3 rounded-lg border border-gray-200 bg-white p-3">
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded border border-gray-300 px-2 py-1.5 text-sm">
            <option value="">All</option>
            <option value="unacknowledged">Unacknowledged</option>
            <option value="escalated">Escalated (Slack sent)</option>
            <option value="acknowledged">Acknowledged</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">Department</span>
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className="rounded border border-gray-300 px-2 py-1.5 text-sm">
            <option value="">All</option>
            {knownDepartments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="ml-auto text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">Acknowledging as (user ID)</span>
          <input
            value={actingAs}
            onChange={(e) => saveActingAs(e.target.value)}
            inputMode="numeric"
            placeholder="e.g. 1"
            className="w-32 rounded border border-gray-300 px-2 py-1.5 text-sm"
          />
        </label>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error} - is the backend running at {process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"}?
        </div>
      )}

      <div className="mt-4 space-y-4">
        {loading && alerts.length === 0 ? (
          <p className="text-sm text-gray-500">Loading alerts...</p>
        ) : alerts.length === 0 && !error ? (
          <p className="rounded border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">No alerts match the current filters.</p>
        ) : (
          alerts.map((a) => <AlertCard key={a.id} alert={a} onAcknowledge={acknowledge} />)
        )}
      </div>
    </main>
  );
}
