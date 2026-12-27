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
import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage();
  p.on("pageerror", (e) => console.log("Browser error", e.message));
  await p.goto(base.slice(0, -4));
  const buffer = pdf.close();
  await p
    .locator("input[type=file]")
    .setInputFiles(
      ["Alpha.pdf", "Beta.pdf"].map((name) => ({
        name,
        buffer,
        mimeType: "application/pdf",
      })),
    );
  await p.getByText("Process Documents").click();
  await p.locator("canvas").waitFor({ timeout: 8000 });
  await p.locator("table input").first().fill("Edited");
  await p.getByText("Next Document").click();
  await p.getByLabel("Next Page").click();
  await p.getByText("Final Review").click({ timeout: 90000 });
  assert.equal(await p.locator("table input").first().inputValue(), "Edited");
  const dl = p.waitForEvent("download");
  await p.getByText("Convert to Excel & Download").click();
  const book = new Excel.Workbook();
  await book.xlsx.readFile(await (await dl).path());
  assert.equal(book.worksheets[0].getCell("B2").value, "Edited");
  assert.equal(book.worksheets.length, 3);
  console.log(
    "Browser passed",
    book.worksheets.map((s) => [s.name, s.rowCount]),
  );
  p.on("dialog", (d) => d.accept());
  await p.getByText("New batch").click();
  await p.waitForTimeout(500);
} finally {
  await b.close();
}
