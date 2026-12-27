import React, { useEffect, useRef, useState } from "react";
import * as pdf from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus } from "lucide-react";
import { Button } from "./button";
pdf.GlobalWorkerOptions.workerSrc = worker;
export function Viewer({
  file,
  page,
  go,
  match,
}: {
  file: File;
  page: number;
  go: (n: number) => void;
  match: string;
}) {
  const [doc, set] = useState<pdf.PDFDocumentProxy>(),
    [zoom, z] = useState(1),
    [error, fail] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file),
      task = pdf.getDocument({ url });
    task.promise.then(set).catch((e) => fail(e.message));
    return () => {
      task.destroy();
      URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(() => {
    if (!doc) return;
    const box = ref.current!;
    let dead = false,
      task: pdf.RenderTask | undefined;
    async function render() {
      const p = await doc!.getPage(page);
      if (dead) return;
      const size = p.getViewport({ scale: 1 }),
        v = p.getViewport({
          scale:
            2 *
            zoom *
            Math.min(
              (box.clientWidth - 32) / size.width,
              (box.clientHeight - 32) / size.height,
            ),
        });
      const canvas = document.createElement("canvas"),
        ctx = canvas.getContext("2d")!;
      canvas.width = v.width;
      canvas.height = v.height;
      canvas.style.width = v.width / 2 + "px";
      task = p.render({ canvas, viewport: v });
      await task.promise;
      const text = await p.getTextContent();
      if (dead) return;
      ctx.fillStyle = "rgba(255,197,0,.38)";
      if (match.trim())
        for (const item of text.items) {
          if (
            !("str" in item) ||
            !item.str.toLowerCase().includes(match.trim().toLowerCase())
          )
            continue;
          const [x, y] = v.convertToViewportPoint(
            item.transform[4],
            item.transform[5],
          );
          ctx.fillRect(
            x,
            y - item.height * v.scale,
            item.width * v.scale,
            item.height * v.scale * 1.25,
          );
        }
      box.replaceChildren(canvas);
    }
    render().catch((e) => {
      if (!dead) fail(e.message);
    });
    return () => {
      dead = true;
      task?.cancel();
    };
  }, [doc, page, zoom, match]);
  return (
    <section>
      <h3>{file.name}</h3>
      <div className="tools">
        <Button
          variant="ghost"
          aria-label="Previous Page"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft />
        </Button>
        Page {page} of {doc?.numPages ?? "…"}
        <Button
          variant="ghost"
          aria-label="Next Page"
          disabled={!doc || page >= doc.numPages}
          onClick={() => go(page + 1)}
        >
          <ChevronRight />
        </Button>
        <span className="grow" />
        <Button
          variant="ghost"
          aria-label="Zoom out"
          onClick={() => z(Math.max(0.4, zoom - 0.2))}
        >
          <Minus />
        </Button>
        {Math.round(zoom * 100)}%
        <Button
          variant="ghost"
          aria-label="Zoom in"
          onClick={() => z(Math.min(5, zoom + 0.2))}
        >
          <Plus />
        </Button>
        <Button variant="ghost" title="Fit to screen" onClick={() => z(1)}>
          <Maximize />
        </Button>
      </div>
      {error}
      <div ref={ref} className="paper" />
    </section>
  );
}
