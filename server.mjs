import express from "express";
import multer from "multer";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@supabase/supabase-js";
import {
  parse,
  ocr,
  agentInput,
  validate,
  check,
  workbook,
} from "./processing.mjs";
import { mkdirSync } from "node:fs";
process.umask(0o077);
mkdirSync("private", { recursive: true });
const cloud = process.env.SUPABASE_URL
  ? createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    )
  : null;
const db = new DatabaseSync("private/data.db");
db.exec(
  "PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY,name TEXT,pdf BLOB,result TEXT)",
);
async function ensure(p) {
  const { error } = await p;
  if (error) throw Error("Supabase storage or database failure");
}
async function persist(j, op) {
  if (!cloud) {
    if (op === "store")
      db.prepare("INSERT INTO docs VALUES(?,?,?,NULL)").run(
        j.id,
        j.name,
        j.buffer,
      );
    if (op === "save")
      db.prepare("UPDATE docs SET result=? WHERE id=?").run(
        JSON.stringify(j.result),
        j.id,
      );
    if (op === "delete") db.prepare("DELETE FROM docs WHERE id=?").run(j.id);
    return;
  }
  const bucket = cloud.storage.from("sheetport"),
    table = cloud.from("sheetport_documents");
  if (op === "store") {
    await ensure(
      bucket.upload(j.id, j.buffer, { contentType: "application/pdf" }),
    );
    await ensure(table.insert({ id: j.id, filename: j.name }));
  }
  if (op === "save")
    await ensure(table.update({ result: j.result }).eq("id", j.id));
  if (op === "delete") {
    await ensure(bucket.remove([j.id]));
    await ensure(table.delete().eq("id", j.id));
  }
}
const jobs = new Map(),
  tickets = new Map(),
  queue = [];
const actions = {
  Store: async (j) => {
    if (!j.buffer.subarray(0, 1024).includes("%PDF-"))
      throw Error("Invalid PDF");
    await persist(j, "store");
  },
  Parse: parse,
  OCR: async (j) => {
    await ocr(j);
    return agentInput(j);
  },
  Validate: (j, req) => {
    j.result = validate(j, req.body.answers);
  },
  Save: (j) => persist(j, "save"),
  Check: (j) => check(j.input),
  Workbook: async (j) => {
    j.file = await workbook(j.input);
  },
  Report: (j) => {
    j.stage = "Failed";
    j.error = j.reason;
  },
};
const worker = express();
worker.use(express.json({ limit: "30mb" }));
worker.post("/internal/:step", async (req, res) => {
  const t = tickets.get(req.body.ticket),
    step = req.params.step;
  if (!t || t.steps[0] !== step || t.busy) return res.sendStatus(403);
  t.busy = true;
  const j = t.j;
  try {
    j.stage = step;
    j.progress = Math.round(100 * (1 - t.steps.length / 6)) + 5;
    const reply = await actions[step](j, req);
    t.steps.shift();
    j.reason = "";
    res.json(reply ?? { ok: true });
  } catch (e) {
    j.reason = e.message;
    res.sendStatus(422);
  } finally {
    t.busy = false;
  }
});
worker.listen(4381, "127.0.0.1");
async function flow(j, key, sequence) {
  const ticket = crypto.randomUUID(),
    steps = sequence.split(" ");
  tickets.set(ticket, { j, steps });
  try {
    const r = await fetch("http://127.0.0.1:5678/webhook/sheetport-" + key, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ticket, id: j.id }),
      signal: AbortSignal.timeout(1500000),
    });
    await r.text();
    console.info("Sheetport", key, r.status, steps[0] || "complete");
    if (!r.ok || steps.length)
      throw Error(
        steps[0] === "Validate"
          ? "Local AI did not finish. Check the Ollama connection in n8n."
          : "n8n did not finish " +
              (steps[0] || key) +
              ". Check workflow logs.",
      );
  } finally {
    tickets.delete(ticket);
  }
}
let running = false;
async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const j = queue.shift();
    if (j.deleted) continue;
    try {
      await flow(j, "extract", "Store Parse OCR Validate Save");
      j.stage = "Ready";
      j.progress = 100;
    } catch (e) {
      j.reason ||= e.message;
      await flow(j, "error", "Report").catch(() => actions.Report(j));
    } finally {
      await j.task?.destroy().catch(() => {});
      delete j.task;
      delete j.pdf;
      delete j.groups;
      delete j.pages;
      delete j.buffer;
      j.finished = true;
      if (j.deleted) await persist(j, "delete").catch(console.error);
    }
  }
  running = false;
}
const app = express();
app.use((req, res, next) => {
  if (
    !["localhost:4380", "127.0.0.1:4380"].includes(req.headers.host) ||
    (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)
  )
    return res.sendStatus(403);
  res.set("Cache-Control", "no-store");
  next();
});
app.use(express.static("dist"), express.json({ limit: "30mb" }));
app.post(
  "/api/jobs",
  multer({ limits: { fileSize: 31457280, files: 1 } }).single("pdf"),
  (req, res) => {
    const { mode, fields, session } = req.body;
    if (
      !req.file ||
      !mode ||
      !session ||
      [...jobs.values()].filter((j) => j.session === session).length >= 10
    )
      return res.sendStatus(400);
    const j = {
      id: crypto.randomUUID(),
      session,
      name: Buffer.from(req.file.originalname, "latin1").toString(),
      buffer: req.file.buffer,
      mode,
      fields: [
        ...new Set(
          fields
            .split(/[,\n]/)
            .map((x) => x.trim())
            .filter(Boolean),
        ),
      ],
      stage: "Queued",
      progress: 1,
      scanned: new Set(),
      time: Date.now(),
    };
    jobs.set(j.id, j);
    queue.push(j);
    res.json({ id: j.id });
    pump();
  },
);
app.get("/api/jobs/:id", (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.sendStatus(404);
  const { stage, progress, error, result } = j;
  res.json({
    stage,
    progress,
    error,
    result: stage === "Ready" ? result : undefined,
  });
});
async function remove(j) {
  j.deleted = true;
  if (j.finished) await persist(j, "delete");
  jobs.delete(j.id);
}
app.delete("/api/jobs/:id", async (req, res) => {
  const j = jobs.get(req.params.id);
  if (j) await remove(j);
  res.sendStatus(204);
});
setInterval(() => {
  for (const j of jobs.values())
    if (Date.now() - j.time > 86400000) remove(j).catch(console.error);
}, 600000);
const files = new Map();
app.post("/api/export", async (req, res) => {
  const j = { input: req.body, id: crypto.randomUUID() };
  try {
    await flow(j, "export", "Check Workbook");
    files.set(j.id, j.file);
    setTimeout(() => files.delete(j.id), 60000);
    res.json({ url: "/api/files/" + j.id });
  } catch (e) {
    res.status(422).json({ error: j.reason || e.message });
  }
});
app.get("/api/files/:id", (req, res) => {
  const file = files.get(req.params.id);
  if (!file) return res.sendStatus(404);
  res.attachment("Sheetport.xlsx").send(file);
});
app.use((e, req, res, next) => res.status(400).json({ error: e.message }));
app.listen(4380, "127.0.0.1", () => console.log("http://127.0.0.1:4380"));
