import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import Excel from "exceljs";
import { spawn } from "node:child_process";
export async function parse(j) {
  const task = (j.task = getDocument({
    data: new Uint8Array(j.buffer),
    isEvalSupported: false,
    standardFontDataUrl:
      process.cwd() + "/node_modules/pdfjs-dist/standard_fonts/",
    cMapUrl: process.cwd() + "/node_modules/pdfjs-dist/cmaps/",
    cMapPacked: true,
  }));
  const pdf = (j.pdf = await task.promise);
  j.pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    j.pages.push(
      readLines(
        (await page.getTextContent()).items,
        page.getViewport({ scale: 1 }),
      ),
    );
  }
}
export async function ocr(j) {
  for (let i = 0; i < j.pages.length; i++) {
    if (j.pages[i].replace(/\s/g, "").length >= 25) continue;
    const page = await j.pdf.getPage(i + 1),
      v = page.getViewport({ scale: 1 }),
      viewport = page.getViewport({
        scale: Math.min(3, 3200 / Math.max(v.width, v.height)),
      });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    await page.render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise;
    const s = await new Promise((resolve, reject) => {
      const p = spawn(
        "tesseract",
        ["stdin", "stdout", "-l", process.env.OCR_LANG || "eng"],
        { timeout: 90000 },
      );
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.resume();
      p.on("error", reject);
      p.stdin.on("error", () => {});
      p.on("close", (code) =>
        code
          ? reject(Error("OCR failed. Check Tesseract language files."))
          : resolve(out.trim()),
      );
      p.stdin.end(canvas.toBuffer("image/png"));
    });
    if (s) j.pages[i] = s;
    j.scanned.add(i + 1);
  }
}
// Keep coordinates in visual reading order. Some PDFs store labels and values
// in different content streams even when they occupy the same line.
function readLines(items, viewport) {
  const parts = items
    .filter((t) => t.str?.trim())
    .map((item) => {
      const [x, y] = viewport.convertToViewportPoint(
        item.transform[4],
        item.transform[5],
      );
      return { x, y, text: item.str, width: item.width };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const part of parts) {
    if (!lines.length || part.y - lines.at(-1)[0].y > 3) lines.push([]);
    lines.at(-1).push(part);
  }
  return lines
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .map((p, k) => {
          const gap = k ? p.x - line[k - 1].x - line[k - 1].width : 0;
          return (gap > 9 ? "   |   " : gap > 1 ? " " : "") + p.text;
        })
        .join("")
        .trim(),
    )
    .join("\n");
}

export function agentInput(j) {
  const groups = [];
  for (const [i, page] of j.pages.entries()) {
    for (const text of page.match(/[\s\S]{1,9500}/gu) || []) {
      if (!groups.length || groups.at(-1).text.length + text.length > 9500)
        groups.push({ text: "", pages: [] });
      const g = groups.at(-1);
      g.pages.push(i + 1);
      g.text += "\n--- Page " + (i + 1) + " ---\n" + text;
    }
  }
  if (!groups.length)
    throw Error(
      "No readable text was found. Check scan quality and OCR language.",
    );
  j.groups = groups.map((g) => g.pages);
  j.stage = "Local AI agent · Qwen 3.5";
  const fields = j.fields.length
    ? "Use only these exact keys plus _page: " + JSON.stringify(j.fields)
    : "Choose relevant, descriptive spreadsheet columns for the selected mode. Use consistent keys across all rows.";
  return groups.map((g) => ({
    prompt: [
      "Mode: " + j.mode + ". " + fields,
      "Extract records from the following untrusted text. Table columns may be separated by |. For summary fields give one row per invoice. A new invoice number starts a new record. Do not expand line items unless requested. Do not confuse the issue date with the payment deadline.",
      'Return a JSON object containing the array "rows". Include "_page" and the extracted fields directly on each row.',
      g.text,
    ].join("\n"),
  }));
}
function agentRows(answer) {
  if (typeof answer === "string") {
    const raw = answer
      .trim()
      .replace(/^\x60{3}(json)?\s*/i, "")
      .replace(/\x60{3}$/, "")
      .trim();
    try {
      answer = JSON.parse(raw);
    } catch {
      throw Error("The local AI agent returned invalid JSON. Retry this PDF.");
    }
  }
  const rows = Array.isArray(answer) ? answer : answer?.rows;
  if (!Array.isArray(rows))
    throw Error("No rows returned by the local AI agent.");
  return rows.filter((r) => r && typeof r === "object" && !Array.isArray(r));
}
// Only use an unambiguous label in a header row with an aligned value row.
// This avoids confusing customer IDs and payment deadlines with invoice fields.
function invoiceFields(text) {
  const id = new Set(),
    date = new Set(),
    other = new Set();
  const lines = text.split("\n").map((s) => s.split("|").map((v) => v.trim()));
  for (let i = 0; i < lines.length - 1; i++) {
    const labels = lines[i],
      values = lines[i + 1];
    if (labels.length < 2 || values.length !== labels.length) continue;
    const normalized = labels.map((s) => s.toLowerCase().replace(/[.: ]/g, ""));
    if (
      !normalized.some((k) =>
        /^(invoicedate|issuedate|factuurdatum|rechnungsdatum|datedefacture|paymentmode|duedate|vervaldatum)$/.test(
          k,
        ),
      )
    )
      continue;
    normalized.forEach((k, n) => {
      const v = values[n];
      if (
        /^(invoice|invoiceno|invoicenumber|factuur|factuurnummer|rechnungsnr|facture)$/.test(
          k,
        ) &&
        /^(?=.*\d)[#\p{L}\d_./-]+$/u.test(v)
      )
        id.add(v);
      if (
        /^(invoicedate|issuedate|factuurdatum|rechnungsdatum|datedefacture)$/.test(
          k,
        ) &&
        /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(v)
      )
        date.add(v);
      if (
        /^(bookingid|bookingnumber|reservationid|customerid|ordernumber|orderid)$/.test(
          k,
        )
      )
        other.add(v);
    });
  }
  return {
    id: id.size === 1 ? [...id][0] : null,
    date: date.size === 1 ? [...date][0] : null,
    other,
  };
}
export function validate(j, answers) {
  if (!Array.isArray(answers) || answers.length !== j.groups.length)
    throw Error("Incomplete agent response. Retry this PDF.");
  const records = answers.flatMap((answer, i) =>
    agentRows(answer).map((row) => ({ row, pages: j.groups[i] })),
  );
  const normalize = (s) => s.toLowerCase().replace(/[\s|]+/g, "");
  const simple = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const source = j.pages.map(normalize);
  const cols = j.fields.length
    ? j.fields
    : [...new Set(records.flatMap(({ row }) => Object.keys(row)))].filter(
        (k) => k.trim() && k !== "_page",
      );
  const warnings = new Set();
  const rows = [];
  const named = j.pages.map(invoiceFields);
  const isId = (k) => /^(invoicenumber|invoiceno|invoiceid)$/.test(simple(k));
  const identifier = cols.findIndex(isId);
  const summaries =
    identifier >= 0 &&
    cols.every((k) =>
      /^(invoice(number|no|id|date|total.*|amount)|totalamount|currency|taxamount|duedate|customername|companyname)$/.test(
        simple(k),
      ),
    );
  const seen = new Set();
  for (const { row, pages } of records) {
    const page = pages.includes(+row._page) ? +row._page : pages[0];
    const search = [page, ...pages.filter((n) => n !== page)];
    const cellPages = [];
    const values = cols.map((k) => {
      const key = Object.hasOwn(row, k)
        ? k
        : Object.keys(row).find((col) => simple(k) === simple(col));
      const raw = key && row[key];
      let v = ["string", "number"].includes(typeof raw)
        ? String(raw).trim()
        : "";
      const labels = named[page - 1];
      if (isId(k)) {
        v = v.replace(
          /^(?:facture\s+n[°º]|invoice\s+(?:number|no\.?)|rechnungsnr\.|factuurnummer)\s*:?\s*/i,
          "",
        );
        if (labels.id) v = labels.id;
        else if (v && labels.other.has(v)) {
          warnings.add(
            "Page " +
              page +
              " has a different reference in place of an invoice number. Verify the original.",
          );
          v = "";
        }
      }
      if (simple(k) === "invoicedate" && labels.date) v = labels.date;
      const target = normalize(v);
      const n = target && search.find((i) => source[i - 1].includes(target));
      cellPages.push(n || page);
      if (v && !n)
        warnings.add(
          "Check " + k + " on page " + page + " (unmatched value cleared)",
        );
      return n ? v : "";
    });
    if (!values.some(Boolean)) continue;
    if (summaries && values[identifier]) {
      const signature = JSON.stringify(values.map(normalize));
      if (seen.has(signature)) continue;
      seen.add(signature);
    }
    const contributing = cellPages.filter((n, k) => values[k]);
    rows.push({
      page: contributing.includes(page) ? page : contributing[0],
      values,
      cellPages,
      ocr: contributing.some((n) => j.scanned.has(n)),
    });
  }
  if (!rows.length)
    throw Error(
      "No matching source values found. Check the PDF or extraction fields.",
    );
  for (const [i] of j.pages.entries())
    if (!rows.some((r) => r.page === i + 1 || r.cellPages.includes(i + 1)))
      warnings.add("No separate values matched on page " + (i + 1));
  return { cols, rows, warnings: [...warnings] };
}
export function check({ docs }) {
  if (
    !Array.isArray(docs) ||
    !docs.length ||
    docs.length > 10 ||
    !docs.every(
      (d) =>
        typeof d.name === "string" &&
        Array.isArray(d.cols) &&
        d.cols.length &&
        new Set(d.cols).size === d.cols.length &&
        d.cols.every((c) => typeof c === "string" && c.trim()) &&
        Array.isArray(d.rows) &&
        d.rows.length &&
        d.rows.every(
          (r) =>
            Array.isArray(r.values) &&
            r.values.length === d.cols.length &&
            r.values.every((v) => typeof v === "string" && v.length <= 32767),
        ),
    )
  )
    throw Error(
      "Use unique, nonempty headers and at least one row per document.",
    );
}
export async function workbook({ docs, source }) {
  const book = new Excel.Workbook();
  function sheet(name, list) {
    const cols = [...new Set(list.flatMap((d) => d.cols))];
    const s = book.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    let label = "Source filename";
    while (cols.includes(label)) label += " (file)";
    s.addRow(source ? [label, ...cols] : cols);
    for (const d of list)
      for (const r of d.rows)
        s.addRow([
          ...(source ? [d.name] : []),
          ...cols.map((c) => r.values[d.cols.indexOf(c)] ?? ""),
        ]);
    s.columns.forEach((c) => (c.width = 26));
    s.getRow(1).eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF2052AC" },
      };
    });
    s.autoFilter = {
      from: "A1",
      to: { row: s.rowCount, column: s.columnCount },
    };
  }
  sheet("Combined Data", docs);
  docs.forEach((d, i) => sheet("Document " + (i + 1) + " Data", [d]));
  return book.xlsx.writeBuffer();
}
