"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { apiDownload, apiFetch } from "@/lib/api";
import type { AuditLogPage } from "@/lib/types";

const ENTITY_TYPES = ["user", "alert", "incident", "risk_score", "risk_weights", "storage", "audit_log"];
const PAGE_SIZE = 25;

interface Filters {
  entity_type: string;
  entity_id: string;
  from: string;
  to: string;
}

const EMPTY: Filters = { entity_type: "", entity_id: "", from: "", to: "" };

export default function AuditPage() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditLogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await apiFetch<AuditLogPage>("/api/v1/audit", { params: { ...applied, page, page_size: PAGE_SIZE } }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load audit log");
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => {
    load();
  }, [load]);

  function apply(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setApplied(draft);
  }

  function reset() {
    setDraft(EMPTY);
    setApplied(EMPTY);
    setPage(1);
  }

  async function exportAs(format: "csv" | "pdf") {
    setExporting(format);
    try {
      await apiDownload("/api/v1/audit/export", { ...applied, format }, `audit_export.${format}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(null);
    }
  }

  const input = "rounded border border-gray-300 bg-white px-2 py-1.5 text-sm";

  return (
    <main className="mx-auto max-w-6xl bg-gray-50 p-4 text-gray-900 sm:p-8" style={{ minHeight: "100vh" }}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Audit &amp; Compliance Log</h1>
          <p className="text-sm text-gray-600">Read-only, insert-only record of every system decision.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => exportAs("csv")} disabled={exporting !== null}
            className="rounded bg-gray-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:opacity-60">
            {exporting === "csv" ? "Exporting..." : "Export CSV"}
          </button>
          <button onClick={() => exportAs("pdf")} disabled={exporting !== null}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
            {exporting === "pdf" ? "Exporting..." : "Export PDF"}
          </button>
        </div>
      </div>

      <form onSubmit={apply} className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-gray-200 bg-white p-3">
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">Entity type</span>
          <select className={input} value={draft.entity_type} onChange={(e) => setDraft({ ...draft, entity_type: e.target.value })}>
            <option value="">All</option>
            {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">Entity ID</span>
          <input className={`${input} w-28`} value={draft.entity_id} onChange={(e) => setDraft({ ...draft, entity_id: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">From</span>
          <input type="date" className={input} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-gray-500">To</span>
          <input type="date" className={input} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </label>
        <button type="submit" className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">Apply</button>
        <button type="button" onClick={reset} className="rounded border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-100">Reset</button>
      </form>

      {error && <div role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <div className="mt-4 overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-gray-100 text-xs uppercase text-gray-600">
            <tr>
              <th className="px-3 py-2">ID</th>
              <th className="px-3 py-2">Time (local)</th>
              <th className="px-3 py-2">Actor</th>
              <th className="px-3 py-2">Action</th>
              <th className="px-3 py-2">Entity</th>
              <th className="px-3 py-2">Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">Loading...</td></tr>
            ) : data && data.items.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">No audit records match the filters.</td></tr>
            ) : (
              data?.items.map((row) => (
                <Fragment key={row.id}>
                  <tr className="border-t border-gray-100 hover:bg-gray-50">
                    <td className="px-3 py-2 font-mono text-xs">{row.id}</td>
                    <td className="whitespace-nowrap px-3 py-2">{new Date(row.created_at).toLocaleString()}</td>
                    <td className="px-3 py-2">{row.actor}</td>
                    <td className="px-3 py-2"><span className="rounded bg-gray-200 px-1.5 py-0.5 text-xs">{row.action}</span></td>
                    <td className="px-3 py-2">{row.entity_type}{row.entity_id ? ` #${row.entity_id}` : ""}</td>
                    <td className="px-3 py-2">
                      <button onClick={() => setExpanded(expanded === row.id ? null : row.id)} className="text-blue-600 hover:underline">
                        {expanded === row.id ? "Hide" : "View"}
                      </button>
                    </td>
                  </tr>
                  {expanded === row.id && (
                    <tr className="bg-gray-50">
                      <td colSpan={6} className="px-3 py-2">
                        <pre className="overflow-x-auto text-xs">{JSON.stringify(row.detail ?? {}, null, 2)}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="mt-3 flex items-center justify-between text-sm text-gray-600">
          <span>{data.total} record{data.total === 1 ? "" : "s"}</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border border-gray-300 bg-white px-2 py-1 disabled:opacity-50">Prev</button>
            <span>Page {data.page} of {data.pages}</span>
            <button disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="rounded border border-gray-300 bg-white px-2 py-1 disabled:opacity-50">Next</button>
          </div>
        </div>
      )}
    </main>
  );
}
