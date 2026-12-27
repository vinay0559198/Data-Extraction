import { PDFDocument } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "node:fs";
const examples = [
  [
    "Kestrel Studio",
    "KS-1048",
    "12 Jun 2026",
    "Oak desk",
    "360.00",
    "Desk lamp",
    "95.00",
    "455.00",
    "#1a4db5",
  ],
  [
    "Harbor Paper",
    "HP-2180",
    "15 Jun 2026",
    "Printing",
    "120.00",
    "Binding",
    "24.00",
    "144.00",
    "#147a74",
  ],
  [
    "Nori Supply",
    "NS-0517",
    "21 Jun 2026",
    "Planters",
    "68.00",
    "Shelves",
    "124.00",
    "192.00",
    "#86512f",
  ],
  [
    "Alpine Works",
    "AW-3051",
    "24 Jun 2026",
    "Assembly",
    "310.00",
    "Delivery",
    "70.00",
    "380.00",
    "#4943ae",
  ],
].map(([name, id, date, item, a, item2, b, total, color], i) => {
  const pdf = new PDFDocument();
  const ctx = pdf.beginPage(600, 708);
  const rect = (x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  const ink = "#122341",
    gray = "#596987";
  function line(t, x, y, size = 18, c = ink, weight = 400, align = "left") {
    ctx.fillStyle = c;
    ctx.font = weight + " " + size + "px Arial";
    ctx.textAlign = align;
    ctx.fillText(t, x, y);
  }
  rect(0, 0, 600, 708, "#ffffff");
  rect(0, 0, 600, 12, color);
  line(name, 40, 82, 32, color, 700);
  line("INVOICE", 560, 81, 23, ink, 700, "right");
  rect(40, 116, 520, 2, "#d3dfef");
  line("BILL TO", 40, 171, 15, gray, 700);
  line("Cedar Lane Co.", 40, 208, 21, ink, 700);
  line("Invoice Number", 286, 170, 17, gray);
  line(id, 560, 170, 18, ink, 700, "right");
  line("Invoice Date", 286, 207, 17, gray);
  line(date, 560, 207, 18, ink, 400, "right");
  rect(40, 266, 520, 49, color);
  line("Description", 58, 298, 17, "white", 700);
  line("Amount", 540, 298, 17, "white", 700, "right");
  line(item, 58, 356, 19);
  line("$" + a, 540, 356, 19, ink, 400, "right");
  rect(40, 380, 520, 1, "#cad7ea");
  line(item2, 58, 419, 19);
  line("$" + b, 540, 419, 19, ink, 400, "right");
  rect(40, 448, 520, 2, "#cad7ea");
  rect(40, 478, 520, 63, "#edf4ff");
  line("Invoice Total", 58, 518, 21, ink, 700);
  line("$" + total, 540, 518, 24, color, 700, "right");
  line("Thank you for your business.", 40, 616, 17, gray);
  line("SAMPLE DOCUMENT", 40, 673, 13, gray, 700);
  pdf.endPage();
  return {
    name: name.replaceAll(" ", "-") + ".pdf",
    buffer: pdf.close(),
    mimeType: "application/pdf",
  };
});

mkdirSync("private/demo", { recursive: true });
for (const { name, buffer } of examples) {
  writeFileSync("private/demo/" + name, buffer);
  console.log("private/demo/" + name);
}
