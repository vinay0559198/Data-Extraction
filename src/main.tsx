import React, { useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  FileText,
  Table2,
  Layers,
  ArrowRight,
  UploadCloud,
  Trash2,
  Plus,
  ChevronLeft,
  ChevronRight,
  X,
  Download,
  SlidersHorizontal,
  ShieldCheck,
  Files,
  Check,
  ArrowLeft,
  Sparkles,
} from "lucide-react";
import { Viewer } from "./viewer";
import { Button as B } from "./button";
import "./style.css";
type Row = {
  cellPages?: number[];
  values: string[];
  page: number;
  ocr?: boolean;
};
type Doc = {
  file: File;
  id?: string;
  stage: string;
  progress: number;
  cols: string[];
  rows: Row[];
  warnings: string[];
  error?: string;
  removed?: boolean;
};
const modes = [
  "General Document",
  "Invoice",
  "Purchase Order",
  "Freight and Shipping Document",
  "Bill of Lading",
  "Packing List",
  "Custom",
];
const missing = (d: Doc) =>
  d.rows.reduce((n, r) => n + r.values.filter((v) => !v.trim()).length, 0);
const ready = (d: Doc) => d.stage === "Ready";
const session = crypto.randomUUID();
async function api(path: string, init?: RequestInit) {
  const res = await fetch("/api/" + path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(data.error || "Request failed. Please retry.");
  return data;
}
function App() {
  const [docs, set] = useState<Doc[]>([]),
    [step, S] = useState(0),
    [idx, I] = useState(0),
    [page, P] = useState(1),
    [match, M] = useState(""),
    [mode, F] = useState(modes[0]),
    [fields, H] = useState(""),
    [combined, C] = useState(true),
    [source, T] = useState(true),
    [busy, L] = useState(false),
    [drag, D] = useState(false),
    [only, O] = useState(false),
    [err, E] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const d = docs[idx],
    done = docs.filter(ready).length,
    all = done === docs.length && !!done;
  function update() {
    set((a) => [...a]);
  }
  function select(i: number) {
    I(i);
    P(1);
    M("");
    O(false);
  }
  function add(files: FileList) {
    const list = Array.from(files);
    if (
      list.length + docs.length > 10 ||
      list.some(
        (f) => !f.name.toLowerCase().endsWith(".pdf") || f.size > 31457280,
      )
    )
      return E("Choose up to 10 PDFs, each no larger than 30 MB.");
    E("");
    set([
      ...docs,
      ...list.map((file) => ({
        file,
        stage: "Waiting",
        progress: 0,
        rows: [],
        cols: [],
        warnings: [],
      })),
    ]);
  }
  function remove(x: Doc) {
    x.removed = true;
    if (x.id)
      api("jobs/" + x.id, { method: "DELETE" }).catch(() =>
        E("Could not delete stored document."),
      );
    set((a) => a.filter((v) => v !== x));
  }
  async function run(x: Doc) {
    x.stage = "Uploading";
    x.error = "";
    x.progress = 0;
    update();
    try {
      if (x.id) await api("jobs/" + x.id, { method: "DELETE" });
      const body = new FormData();
      body.append("session", session);
      body.append("pdf", x.file);
      body.append("mode", mode);
      body.append("fields", mode === "Custom" ? fields : "");
      x.id = (await api("jobs", { method: "POST", body })).id;
      while (!x.removed) {
        const { stage, error, progress, result } = await api("jobs/" + x.id);
        Object.assign(x, { stage, error, progress }, result);
        update();
        if (ready(x) || error) return;
        await new Promise((r) => setTimeout(r, 900));
      }
      await api("jobs/" + x.id, { method: "DELETE" });
    } catch (e) {
      x.stage = "Failed";
      x.error = (e as Error).message;
      update();
    }
  }
  async function download() {
    L(true);
    E("");
    try {
      const { url } = await api("export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          docs: docs.map((x) => ({
            name: x.file.name,
            cols: x.cols,
            rows: x.rows,
          })),
        }),
      });
      const a = document.createElement("a");
      a.href = url;
      a.download = "Sheetport.xlsx";
      a.click();
    } catch (e) {
      E((e as Error).message);
    } finally {
      L(false);
    }
  }
  function column(x: Doc, k?: number) {
    const val = prompt("Column name", k === undefined ? "" : x.cols[k])?.trim();
    if (!val || val === x.cols[k ?? -1]) return;
    if (x.cols.includes(val)) return alert("Choose a unique column name.");
    if (k === undefined) {
      x.cols.push(val);
      x.rows.forEach((r) => r.values.push(""));
    } else x.cols[k] = val;
    update();
  }
  function grid(list: Doc[], merge = false) {
    const cols = [...new Set(list.flatMap((x) => x.cols))];
    return (
      <section>
        <div className="tools">
          <strong>{merge ? "Combined data" : "Extracted data"}</strong>
          <span className="grow" />
          {!merge && (
            <>
              <B
                variant="outline"
                onClick={() => {
                  d.rows.push({ page, values: d.cols.map(() => "") });
                  update();
                }}
              >
                <Plus />
                Row
              </B>
              <B variant="outline" onClick={() => column(d)}>
                <Plus />
                Column
              </B>
            </>
          )}
        </div>
        {step === 1 && (
          <div className="tools">
            <label>
              <input type="checkbox" checked={only} onChange={() => O(!only)} />{" "}
              Page {page} only
            </label>
            <span className="grow" />
            {missing(d)} missing
          </div>
        )}
        <div className="gridbox">
          <table>
            <thead>
              <tr>
                <th>Page</th>
                {merge && source && <th>Source filename</th>}
                {cols.map((c, i) => (
                  <th key={c}>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        disabled={merge}
                        title="Rename column"
                        onClick={() => column(d, i)}
                      >
                        {c}
                      </button>
                      {!merge && (
                        <button
                          title="Delete column"
                          disabled={cols.length === 1}
                          onClick={() => {
                            d.cols.splice(i, 1);
                            d.rows.forEach((r) => {
                              r.values.splice(i, 1);
                              r.cellPages?.splice(i, 1);
                            });
                            update();
                          }}
                        >
                          <X />
                        </button>
                      )}
                    </div>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {list.flatMap((x, n) =>
                x.rows.map((r, i) =>
                  step === 1 &&
                  only &&
                  r.page !== page &&
                  !r.cellPages?.includes(page) ? null : (
                    <tr key={n + "-" + i}>
                      <td>
                        <button
                          onClick={() => {
                            select(docs.indexOf(x));
                            P(r.page);
                            S(1);
                          }}
                        >
                          {r.page}
                          {r.ocr ? " · OCR" : ""}
                        </button>
                      </td>
                      {merge && source && <td>{x.file.name}</td>}
                      {cols.map((c) => {
                        const k = x.cols.indexOf(c),
                          v = r.values[k] ?? "";
                        return (
                          <td
                            key={c}
                            className={
                              k < 0
                                ? "na"
                                : !v.trim()
                                  ? "missing"
                                  : r.ocr
                                    ? "scan"
                                    : ""
                            }
                          >
                            <input
                              aria-label={c + " row " + (i + 1)}
                              value={v}
                              placeholder={k < 0 ? "—" : !v ? "Missing" : ""}
                              onFocus={() => {
                                if (!merge) {
                                  P(r.cellPages?.[k] ?? r.page);
                                  M(v);
                                }
                              }}
                              onChange={(e) => {
                                if (k < 0) {
                                  x.cols.push(c);
                                  x.rows.forEach((a) => a.values.push(""));
                                }
                                r.values[x.cols.indexOf(c)] = e.target.value;
                                update();
                              }}
                            />
                          </td>
                        );
                      })}
                      <td>
                        <button
                          title="Delete row"
                          disabled={x.rows.length === 1}
                          onClick={() => {
                            x.rows.splice(i, 1);
                            update();
                          }}
                        >
                          <Trash2 />
                        </button>
                      </td>
                    </tr>
                  ),
                ),
              )}
            </tbody>
          </table>
        </div>
        <small>
          Amber cells need a value. Review blue OCR cells against the original
          PDF.
        </small>
      </section>
    );
  }
  const tabs = (
    <div className="tabs">
      {docs.map((x, i) => (
        <button
          key={i}
          className={idx === i && (!combined || step === 1) ? "active" : ""}
          onClick={() => {
            select(i);
            C(false);
          }}
        >
          <b>
            {i + 1}. {x.file.name}
          </b>
          <span>
            {ready(x)
              ? "Extracted · " +
                (missing(x) || x.warnings.length || x.rows.some((r) => r.ocr)
                  ? "Review needed"
                  : "Source matched")
              : x.stage + " · Pending validation"}
          </span>
          <progress value={x.progress} max="100" />
        </button>
      ))}
    </div>
  );
  return (
    <>
      <header>
        <div className="brand">
          <i>
            <Layers />
          </i>
          Sheetport
        </div>
        <nav>
          {["Upload", "Extract", "Review"].map((s, i) => (
            <React.Fragment key={s}>
              {i > 0 && <hr />}
              <span className={i <= step ? "on" : ""}>
                <b>{i < step ? <Check /> : i + 1}</b>
                {s}
              </span>
            </React.Fragment>
          ))}
        </nav>
        <div className="secure">
          <ShieldCheck />
          Local workspace
        </div>
      </header>
      <main className={step ? "wide" : ""}>
        {err && (
          <p role="alert">
            {err} <button onClick={() => E("")}>Dismiss</button>
          </p>
        )}
        {step === 0 ? (
          <>
            <h1>AI PDF to Excel Converter</h1>
            <p>
              Extract data from your PDFs, review each record and download one
              Excel workbook.
            </p>
            <section className="upload">
              <div
                className={"drop " + (drag ? "drag" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  D(true);
                }}
                onDragLeave={() => D(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  D(false);
                  add(e.dataTransfer.files);
                }}
              >
                <div className="art">
                  <i>
                    <FileText />
                    <b>PDF</b>
                  </i>
                  <ArrowRight />
                  <i>
                    <Table2 />
                    <b>XLSX</b>
                  </i>
                </div>
                <h2>Drop your PDFs here</h2>
                <p>Up to 10 documents · 30 MB per PDF</p>
                <input
                  hidden
                  type="file"
                  accept=".pdf"
                  multiple
                  ref={input}
                  onChange={(e) => {
                    if (e.target.files) add(e.target.files);
                    e.target.value = "";
                  }}
                />
                <B
                  disabled={docs.length === 10}
                  onClick={() => input.current?.click()}
                >
                  <UploadCloud />
                  Upload PDF Documents
                </B>
              </div>
              <div className="mode">
                <SlidersHorizontal />
                <div>
                  <strong>Extraction mode</strong>
                  <div>Choose the type of data to extract.</div>
                </div>
                <select value={mode} onChange={(e) => F(e.target.value)}>
                  {modes.map((m) => (
                    <option key={m} value={m}>
                      {m} Data Extraction
                    </option>
                  ))}
                </select>
              </div>
              {mode === "Custom" && (
                <textarea
                  value={fields}
                  onChange={(e) => H(e.target.value)}
                  placeholder="Enter field names separated by commas or new lines"
                />
              )}
            </section>
            <section>
              <div className="tools">
                <Files />
                <strong>Documents</strong>
                <em>{docs.length} / 10</em>
                <span className="grow" />
                <B
                  variant="ghost"
                  disabled={!docs.length}
                  onClick={() => docs.forEach(remove)}
                >
                  <Trash2 />
                  Clear All Documents
                </B>
              </div>
              {!docs.length ? (
                <div className="empty">Uploaded PDFs will appear here.</div>
              ) : (
                docs.map((x, i) => (
                  <div className="tools" key={i}>
                    <FileText />
                    {x.file.name}
                    <span className="grow" />
                    <em>{x.stage}</em>
                    <B
                      variant="ghost"
                      aria-label="Remove document"
                      onClick={() => remove(x)}
                    >
                      <X />
                    </B>
                  </div>
                ))
              )}
            </section>
            <footer>
              <B
                disabled={
                  !docs.length ||
                  (mode === "Custom" && !fields.replace(/[,\s]/g, ""))
                }
                onClick={() => {
                  select(0);
                  S(1);
                  docs.forEach(run);
                }}
              >
                <Sparkles />
                Process Documents
                <ArrowRight />
              </B>
            </footer>
          </>
        ) : (
          <>
            <div className="tools bare">
              <h1>{step === 1 ? "Document workspace" : "Final review"}</h1>
              <span className="grow" />
              <B
                variant="outline"
                onClick={() => {
                  if (confirm("Clear this batch and all edits?")) {
                    docs.forEach(remove);
                    select(0);
                    S(0);
                    E("");
                  }
                }}
              >
                New batch
              </B>
            </div>
            <p>
              {done} of {docs.length} PDFs processed ·{" "}
              {docs.reduce((a, x) => a + x.rows.length, 0)} records ·{" "}
              {docs.reduce((a, x) => a + missing(x), 0)} missing values
            </p>
            {tabs}
            {docs.map(
              (x, i) =>
                x.warnings.length > 0 && (
                  <p key={i} role="alert">
                    {x.file.name} — {x.warnings.join(", ")}
                  </p>
                ),
            )}
            {step === 1 ? (
              <>
                <div className="tools bare">
                  <B
                    variant="outline"
                    disabled={!idx}
                    onClick={() => select(idx - 1)}
                  >
                    <ChevronLeft />
                    Previous Document
                  </B>
                  Document {idx + 1} of {docs.length}
                  <B
                    variant="outline"
                    disabled={idx === docs.length - 1}
                    onClick={() => select(idx + 1)}
                  >
                    Next Document
                    <ChevronRight />
                  </B>
                  <span className="grow" />
                  <B
                    disabled={!all}
                    onClick={() => {
                      C(true);
                      S(2);
                    }}
                  >
                    Final Review
                    <ArrowRight />
                  </B>
                </div>
                <div className="split">
                  <Viewer
                    key={idx}
                    file={d.file}
                    page={page}
                    go={(n) => {
                      P(n);
                      M("");
                    }}
                    match={match}
                  />
                  {ready(d) ? (
                    grid([d])
                  ) : (
                    <section className="waiting">
                      {d.error ? (
                        <>
                          {d.error}
                          <B onClick={() => run(d)}>Retry document</B>
                          <B
                            variant="outline"
                            onClick={() => {
                              remove(d);
                              select(0);
                              if (docs.length === 1) S(0);
                            }}
                          >
                            Remove PDF
                          </B>
                        </>
                      ) : (
                        <>
                          <Sparkles />
                          {d.stage}
                          <progress max="100" value={d.progress} />
                        </>
                      )}
                    </section>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="tools bare">
                  <B variant="ghost" onClick={() => S(1)}>
                    <ArrowLeft />
                    Workspace
                  </B>
                  <B
                    variant={combined ? "default" : "outline"}
                    onClick={() => C(true)}
                  >
                    Combined dataset
                  </B>
                  <B
                    variant={!combined ? "default" : "outline"}
                    onClick={() => C(false)}
                  >
                    Individual document
                  </B>
                  <span className="grow" />
                  <label>
                    <input
                      type="checkbox"
                      checked={source}
                      onChange={() => T(!source)}
                    />{" "}
                    Include source filename
                  </label>
                </div>
                {combined ? grid(docs, true) : grid([d])}
                <footer>
                  <B disabled={busy} onClick={download}>
                    <Download />
                    {busy ? "Generating…" : "Convert to Excel & Download"}
                  </B>
                </footer>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
