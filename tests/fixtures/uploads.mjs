import sharp from "sharp";
import ExcelJS from "exceljs";
import { zipSync, strToU8 } from "fflate";
import { prepareUpload, publicUpload } from "../../lib/uploads.mjs";

export async function uploadFixtures() {
  const image = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#ffdd22"/><text x="128" y="164" text-anchor="middle" font-family="Arial" font-size="100" fill="black">73</text></svg>')).png().toBuffer();
  const docx = Buffer.from(zipSync({
    "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    "_rels/.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    "word/document.xml": strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>The project codename is Amber Orchard. Budget: 47 dollars.</w:t></w:r></w:p></w:body></w:document>'),
  }));
  const pptx = Buffer.from(zipSync({
    "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    "ppt/slides/slide1.xml": strToU8('<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Launch target: September 23</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'),
  }));
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Inventory");
  sheet.addRow(["Item", "Quantity"]);
  sheet.addRow(["Sensors", 17]);
  sheet.addRow(["Motors", 8]);
  sheet.getCell("B4").value = { formula: "SUM(B2:B3)", result: 25 };
  const xlsx = Buffer.from(await workbook.xlsx.writeBuffer());
  return [
    { name: "number.png", mimeType: "image/png", buffer: image },
    { name: "project.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: docx },
    { name: "inventory.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: xlsx },
    { name: "launch.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: pptx },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Access phrase: Violet Harbor. Count: 63.") },
  ];
}

export async function mockUploads(page, cloud) {
  const uploads = new Map();
  await page.route("**/api/uploads**", async route => {
    const request = route.request();
    try {
      if (request.method() === "POST") {
        const form = await new Request("http://localhost/upload", { method: "POST", headers: { "Content-Type": request.headers()["content-type"] }, body: request.postDataBuffer() }).formData();
        const file = form.get("file");
        const bytes = Buffer.from(await file.arrayBuffer());
        const prepared = await prepareUpload(file.name, bytes);
        if (form.get("temporary") === "true") prepared.temporary = true;
        const saved = publicUpload(prepared);
        uploads.set(saved.id, { file: saved, bytes, prepared });
        return route.fulfill({ json: { file: saved } });
      }
      const id = new URL(request.url()).searchParams.get("id");
      if (!uploads.has(id)) return route.fulfill({ status: 404, json: { error: "Attachment unavailable" } });
      if (request.method() === "DELETE") {
        if (cloud && [...cloud.chats.values()].some(chat => chat.messages.some(message => message.attachments?.some(file => file.id === id)))) return route.fulfill({ status: 409, json: { error: "File belongs to saved chat" } });
        uploads.delete(id);
        return route.fulfill({ json: { deleted: true } });
      }
      const upload = uploads.get(id);
      return route.fulfill({ contentType: upload.file.type, body: upload.bytes });
    } catch (error) { return route.fulfill({ status: error.status || 400, json: { error: error.message } }); }
  });
  return uploads;
}
