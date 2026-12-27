import { PDFDocument, createCanvas } from "@napi-rs/canvas";
import Excel from "exceljs";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:4380/api";
const pdf = new PDFDocument();
for (let i = 0; i < 2; i++) {
  const page = pdf.beginPage(600, 800),
    canvas = createCanvas(600, 800),
    ctx = i ? canvas.getContext("2d") : page;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 600, 800);
  ctx.fillStyle = "black";
  ctx.font = "26px Arial";
  ctx.fillText("Invoice Number: 845" + i, 60, 120);
  ctx.fillText("Total Amount: 520.00", 60, 200);
  if (i) page.drawImage(canvas, 0, 0);
  pdf.endPage();
}
const form = new FormData();
form.append("pdf", new Blob([pdf.close()]), "test.pdf");
form.append("session", crypto.randomUUID());
form.append("mode", "Invoice");
form.append("fields", "Invoice Number,Total Amount");
const { id } = await (
  await fetch(base + "/jobs", { method: "POST", body: form })
).json();
console.log(id);
const url = base + "/jobs/" + id;
let last;
while (true) {
  const { stage, result, error } = await (await fetch(url)).json();
  if (last !== stage) console.log(stage);
  last = stage;
  if (error) throw Error(error);
  if (result) {
    console.log(JSON.stringify(result));
    assert(
      result.rows.some((r) => r.ocr && r.values.includes("8451")) &&
        result.rows.some((r) => r.values.includes("8450")),
    );
    const docs = [
      { name: "test.pdf", ...result },
      { name: "other.pdf", cols: ["Extra"], rows: [{ values: ["=1+1"] }] },
    ];
    const out = await (
      await fetch(base + "/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ docs, source: true }),
      })
    ).json();
    if (out.error) throw Error(out.error);
    const book = new Excel.Workbook();
    await book.xlsx.load(
      await (await fetch(new URL(out.url, base))).arrayBuffer(),
    );
    assert.equal(book.worksheets.length, 3);
    assert.equal(book.worksheets[2].getCell("B2").value, "=1+1");
    await fetch(url, { method: "DELETE" });
    console.log("Passed");
    break;
  }
  await new Promise((r) => setTimeout(r, 1000));
}
