// Turns ANY uploaded file into plain text before parseSpecText() reads it.
// - .pdf  -> text extracted with pdf.js  (npm i pdfjs-dist)
// - others (.json, .txt, .md, .csv, .yaml, .log ...) -> read as text

export async function readFileText(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") return readPdf(file);
  return file.text();
}

async function readPdf(file) {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;

  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = "";
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    out += content.items.map((i) => i.str + (i.hasEOL ? "\n" : " ")).join("") + "\n";
  }
  return out;
}