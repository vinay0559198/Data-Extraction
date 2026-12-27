# Sheetport · PDF to Excel

Turn a batch of PDFs into one Excel workbook. Sheetport runs a local Qwen model through a single n8n workflow, then lets you check each value against the original page before you download the file.

[Feature tour](#feature-tour) · [Run locally](#run-locally) · [Try the demo](#try-the-demo) · [n8n workflow](workflows.json)

![Sheetport highlighting invoice KS-1048 on the left while the matching spreadsheet cell is selected on the right](docs/images/workspace.png)

## Feature tour

### Pick the fields you need

Drop up to **10 PDFs** into a batch, each up to 30 MB. Choose general extraction, invoices, purchase orders, freight and shipping, bills of lading, packing lists or custom columns. In the example below, four fictional invoices share three columns.

![Four documents queued with custom fields for invoice number, date and total](docs/images/upload.png)

### Check the source

- **Scanned pages** — PDF.js reads the text layer. Tesseract runs on pages with fewer than 25 non-whitespace characters.
- **Source navigation** — Click a cell to jump to its source page. When the value matches a native text fragment, the viewer highlights it. Document and page controls work independently.
- **Editable rows** — Correct values, rename columns, add or remove rows and columns, and filter to the current page. Amber cells indicate blanks. Blue cells flag rows that use OCR.
- **Individual retries** — If a PDF fails, retry that file without starting the batch over.

### Review and download

Switch between individual documents and the combined table. Choose whether to include the source filename, then download an `.xlsx` with **Combined Data** and one sheet per PDF. Values are exported as text to preserve the original formatting and leading zeros.

![Final review showing four invoice records with filenames and the Excel download button](docs/images/review.png)

## Run locally

The tested setup uses macOS, Node.js 26, Docker Desktop, n8n 2.49.6, Tesseract and Ollama. The web app and worker run on the host. n8n runs in Docker. Keep all services on a trusted machine.

1. Install Node.js, Docker Desktop, Tesseract and Ollama. Start Ollama and make sure `tesseract` is on the shell path.
2. Prepare the model and app.

   ```sh
   git clone https://github.com/vinay0559198/sheetport.git
   cd sheetport
   ollama pull qwen3.5:4b
   npm ci
   npm run build
   ```

3. If you already run n8n on port 5678 in Docker Desktop, use that instance. Otherwise start a local container.

   ```sh
   docker run -d --name sheetport-n8n \
     -p 127.0.0.1:5678:5678 \
     -v sheetport_n8n:/home/node/.n8n \
     n8nio/n8n:2.49.6
   ```

4. Open [local n8n](http://localhost:5678), complete owner setup if prompted, and import [workflows.json](workflows.json) into a new workflow. Open **Qwen 3.5 • Ollama**, create or select an Ollama connection with base URL `http://host.docker.internal:11434`, test it and publish the workflow. No cloud model key is required.
5. Run `npm start`. Open [Sheetport](http://127.0.0.1:4380) and start processing from the upload screen. The app creates the temporary job ticket required by the webhooks.

## Try the demo

Run `npm run demo` to create four fictional invoices in `private/demo/`. Upload them, select **Custom Data Extraction** and enter the following fields.

```text
Invoice Number, Invoice Date, Invoice Total
```

Click **Process Documents**. Select the first invoice number to see its location in the PDF. Choose **Final Review** and **Convert to Excel & Download**. The screenshots above come from this example. The expected workbook contains five sheets.

| Invoice | Date | Total |
| --- | --- | ---: |
| KS-1048 | 12 Jun 2026 | $455.00 |
| HP-2180 | 15 Jun 2026 | $144.00 |
| NS-0517 | 21 Jun 2026 | $192.00 |
| AW-3051 | 24 Jun 2026 | $380.00 |

## One n8n workflow

```mermaid
flowchart LR
  A[PDF job] --> B[Store and parse] --> C[OCR if needed] --> D[AI Agent]
  M[Local Qwen via Ollama] --> D
  D --> E[Check against source] --> F[Review in Sheetport]
  F --> G[Export job] --> H[Validate rows] --> I[Excel workbook]
  J[Failed job] --> K[Report error] --> L[Retry in Sheetport]
```

The [server](server.mjs) queues one PDF at a time. The workflow uses three POST routes on port 5678 and calls the worker on port 4381 through `host.docker.internal`. The [processing module](processing.mjs) handles PDF parsing, OCR, source matching and Excel generation.

| Webhook | Purpose |
| --- | --- |
| `sheetport-extract` | Extract fields with the local model and save source-matched rows. |
| `sheetport-export` | Validate edits, build the workbook and return a one-minute download link through the app. |
| `sheetport-error` | Report the failed document so the user can retry it. |

## Verification

With the app, n8n and Ollama running, use `npm test` for a two-page PDF with both digital and scanned content. Run `npm run browser` with Chrome installed to check navigation, edits and the downloaded workbook.

A separate test using ten [invoice2data sample PDFs](https://github.com/invoice-x/invoice2data/tree/master/tests/compare) produced ten records and eleven sheets. The ten dates and totals matched the reference data. One receipt supplied a booking ID only, so its invoice number stayed blank. Results will vary with layout and scan quality. To repeat the batch check, place the ten comparison PDFs other than SammyMaystoneLinesTest.pdf in a sibling `../Samples/` directory and run `node check-batch.mjs`. This writes `../Agent-batch.xlsx` and checks sheet and row counts.

## Data handling and limits

- The default SQLite database at `private/data.db` stores PDFs and extraction results. **New batch** requests deletion. The server expires active jobs after roughly 24 hours. Restarting can leave stored records behind, and refreshing loses browser edits.
- Optional Supabase storage requires [schema.sql](schema.sql) and a server-only `.env` with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Enabling it sends PDFs and data to that project. Set `OCR_LANG` to use installed Tesseract language packs.
- The app is designed for one trusted local user and has no multi-user sign-in or TLS. Document text passes through n8n and Ollama. Protect the editor and avoid pinning sensitive data.
- Check values before use. A match in the PDF does not establish that the value belongs to the requested field. Mixed image and text pages can skip OCR. Long documents are split into groups of up to 9,500 characters and can require manual reconciliation.
