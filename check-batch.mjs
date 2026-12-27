import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
import Excel from "exceljs";
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage();
  const paths = fs
    .readdirSync("../Samples")
    .filter((f) => f.endsWith(".pdf"))
    .map((f) => "../Samples/" + f);
  await p.goto("http://127.0.0.1:4380/");
  await p.locator("input[type=file]").setInputFiles(paths);
  await p.locator("select").selectOption("Custom");
  await p
    .locator("textarea")
    .fill("Invoice Number, Invoice Date, Invoice Total Including Tax");
  assert.equal(paths.length, 10);
  const results = {};
  p.on("response", async (r) => {
    if (r.url().includes("/jobs/") && r.request().method() === "GET") {
      const j = await r.json().catch(() => ({}));
      if (j.error || j.result) {
        results[r.url()] = j;
        console.log(
          Object.keys(results).length,
          j.stage,
          j.error || j.result.rows.length,
        );
      }
    }
  });
  await p.getByText("Process Documents").click();
  for (let i = 0; i < 600 && Object.keys(results).length < 10; i++)
    await p.waitForTimeout(1000);
  console.log(await p.locator(".tabs").innerText());
  assert.equal(Object.keys(results).length, 10);
  assert(await p.getByText("Final Review").isEnabled());
  {
    await p.getByText("Final Review").click();
    const dl = p.waitForEvent("download");
    await p.getByText("Convert to Excel & Download").click();
    await (await dl).saveAs("../Agent-batch.xlsx");
    const book = new Excel.Workbook();
    await book.xlsx.readFile("../Agent-batch.xlsx");
    assert.equal(book.worksheets.length, 11);
    assert.equal(book.worksheets[0].rowCount, 11);
    console.log("Ten records and eleven sheets verified.");
  }
} finally {
  await b.close();
}
