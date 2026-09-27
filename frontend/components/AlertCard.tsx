"use client";

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import type { Alert } from "@/lib/types";

interface Props {
  alert: Alert;
  onAcknowledge: (alertId: number, note: string) => Promise<void>;
}

const SEVERITY_STYLES: Record<string, string> = {
  critical: "bg-red-600 text-white",
  high: "bg-orange-500 text-white",
  medium: "bg-yellow-400 text-black",
};

const STATUS_STYLES: Record<string, string> = {
  unacknowledged: "bg-amber-100 text-amber-800 border-amber-300",
  escalated: "bg-red-100 text-red-800 border-red-300",
  acknowledged: "bg-green-100 text-green-800 border-green-300",
};

interface Reason {
  label: string;
  percent: number;
}

/** Turn the alert's SHAP data into [{label, percent}] - prefers numeric shap_values, else parses the sentence. */
function reasonsFor(alert: Alert): Reason[] {
  if (alert.shap_values && Object.keys(alert.shap_values).length > 0) {
    return Object.entries(alert.shap_values)
      .map(([key, v]) => ({
        label: key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
        percent: Math.round(v * 100),
      }))
      .sort((a, b) => b.percent - a.percent);
  }
  if (!alert.explanation) return [];
  return alert.explanation
    .split(",")
    .map((part) => /^(.*?)\s*\+?(\d+(?:\.\d+)?)\s*%\s*\.?$/.exec(part.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ label: m[1].trim(), percent: Math.round(parseFloat(m[2])) }))
    .sort((a, b) => b.percent - a.percent);
}

export default function AlertCard({ alert, onAcknowledge }: Props) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reasons = reasonsFor(alert);
  const acknowledged = alert.status === "acknowledged";

  async function acknowledge() {
    setBusy(true);
    setError(null);
    try {
      await onAcknowledge(alert.id, note.trim());
      setNote("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to acknowledge");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-lg border border-gray-300 bg-white p-4 text-gray-900 shadow-sm">
      <header className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 text-xs font-semibold uppercase ${SEVERITY_STYLES[alert.severity] ?? "bg-gray-500 text-white"}`}>
          {alert.severity}
        </span>
        <span className={`rounded border px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[alert.status]}`}>{alert.status}</span>
        <span className="text-xs text-gray-500">Alert #{alert.id}</span>
        <span className="ml-auto text-xs text-gray-500" title={alert.sent_at}>
          sent {formatDistanceToNow(new Date(alert.sent_at), { addSuffix: true })}
        </span>
      </header>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{alert.user_name ?? `User ${alert.user_id}`}</h3>
          <p className="text-sm text-gray-600">{alert.department ?? "Unknown department"}</p>
        </div>
        <div className="text-right">
          <div className="text-3xl font-bold leading-none">
            {Math.round(alert.risk_percent)}
            <span className="text-base font-normal text-gray-500"> / 100</span>
          </div>
          {alert.probability_p !== null && (
            <div className="text-xs text-gray-500">P(Attack) {Math.round(alert.probability_p * 100)}%</div>
          )}
        </div>
      </div>

      <section className="mt-4" aria-label="Why was this flagged?">
        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Why was this flagged? (SHAP)</h4>
        {reasons.length > 0 ? (
          <ul className="space-y-1.5">
            {reasons.map((r) => (
              <li key={r.label} className="text-sm">
                <div className="flex justify-between">
                  <span>{r.label}</span>
                  <span className="font-mono text-gray-600">+{r.percent}%</span>
                </div>
                <div className="h-1.5 w-full rounded bg-gray-200">
                  <div className="h-1.5 rounded bg-red-500" style={{ width: `${Math.min(100, r.percent)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-600">{alert.explanation ?? "No explanation available."}</p>
        )}
      </section>

      {alert.slack_sent_at && !acknowledged && (
        <p className="mt-3 rounded bg-red-50 px-2 py-1 text-xs text-red-700">
          Slack notified {formatDistanceToNow(new Date(alert.slack_sent_at), { addSuffix: true })}
        </p>
      )}

      <footer className="mt-4 border-t border-gray-200 pt-3">
        {acknowledged ? (
          <p className="text-sm text-green-700">
            Acknowledged
            {alert.acknowledged_at && ` ${formatDistanceToNow(new Date(alert.acknowledged_at), { addSuffix: true })}`}
            {alert.acknowledgment_note && <span className="text-gray-600"> - &ldquo;{alert.acknowledgment_note}&rdquo;</span>}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (e.g. confirmed legitimate)"
              maxLength={2000}
              className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1.5 text-sm"
              aria-label="Acknowledgment note"
            />
            <button
              onClick={acknowledge}
              disabled={busy}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? "Acknowledging..." : "Acknowledge"}
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </footer>
    </article>
  );
}
