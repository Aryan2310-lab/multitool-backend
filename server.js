console.log("Server starting...");

require("dotenv").config();

const express = require("express");
const multer = require("multer");
const sharp = require("sharp");
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");
const cors = require("cors");
const fetch = require("node-fetch");
const FormData = require("form-data");
const { v4: uuidv4 } = require("uuid");

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");
if (!fs.existsSync("processed")) fs.mkdirSync("processed");

/////////////////////////////////////////////////////////
// IMAGE PROCESS (convert / resize / compress)
/////////////////////////////////////////////////////////

app.post("/api/image-process", upload.single("image"), async (req, res) => {

  try {

    const { format, width, height, quality } = req.body;

    const inputPath = req.file.path;

    const outputPath = `processed/${Date.now()}_${req.file.originalname}.${format}`;

    let image = sharp(inputPath);

    if (width || height) {
      image = image.resize(
        width ? parseInt(width) : null,
        height ? parseInt(height) : null
      );
    }

    if (format === "jpeg") {
      image = image.jpeg({ quality: parseInt(quality) || 80 });
    }
    else if (format === "png") {
      image = image.png({ quality: parseInt(quality) || 80 });
    }
    else {
      image = image.toFormat(format);
    }

    await image.toFile(outputPath);

    fs.unlinkSync(inputPath);

    res.download(outputPath, () => {
      fs.unlinkSync(outputPath);
    });

  } catch (err) {
    console.error(err);
    res.status(500).send("Image processing failed");
  }

});

/////////////////////////////////////////////////////////
// IMAGE TO PDF
/////////////////////////////////////////////////////////

app.post("/api/image-to-pdf", upload.array("images"), (req, res) => {

  try {

    const outputPDF = `processed/${Date.now()}_output.pdf`;

    const doc = new PDFDocument();

    const stream = fs.createWriteStream(outputPDF);

    doc.pipe(stream);

    req.files.forEach((file, index) => {

      if (index > 0) doc.addPage();

      doc.image(file.path, {
        fit: [500, 700],
        align: "center",
        valign: "center"
      });

      fs.unlinkSync(file.path);

    });

    doc.end();

    stream.on("finish", () => {

      res.download(outputPDF, () => {
        fs.unlinkSync(outputPDF);
      });

    });

  } catch (err) {
    console.error(err);
    res.status(500).send("PDF creation failed");
  }

});

/////////////////////////////////////////////////////////
// FILE TRANSFER SYSTEM
/////////////////////////////////////////////////////////

const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;

const fileStorage = new Map();

app.post("/api/file-transfer", upload.single("file"), (req, res) => {

  const fileId = uuidv4();

  const filePath = req.file.path;

  const uploadedAt = Date.now();

  fileStorage.set(fileId, {
    path: filePath,
    name: req.file.originalname,
    uploadedAt
  });

  const base = process.env.BASE_URL || "http://localhost:3000";

  res.json({
    url: `${base}/file/${fileId}`
  });

});

/////////////////////////////////////////////////////////
// FILE DOWNLOAD
/////////////////////////////////////////////////////////

app.get("/file/:id", (req, res) => {

  const file = fileStorage.get(req.params.id);

  if (!file) return res.status(404).send("File not found");

  if (Date.now() - file.uploadedAt > TWO_DAYS) {

    try { fs.unlinkSync(file.path); } catch {}

    fileStorage.delete(req.params.id);

    return res.status(404).send("File expired");

  }

  res.download(file.path, file.name);

});

/////////////////////////////////////////////////////////
// AUTO CLEANUP
/////////////////////////////////////////////////////////

setInterval(() => {

  const now = Date.now();

  for (const [id, file] of fileStorage.entries()) {

    if (now - file.uploadedAt > TWO_DAYS) {

      try { fs.unlinkSync(file.path); } catch {}

      fileStorage.delete(id);

    }

  }

}, 60 * 60 * 1000); // every hour

/////////////////////////////////////////////////////////
// BACKGROUND REMOVER
/////////////////////////////////////////////////////////

app.post("/api/remove-bg", upload.single("image"), async (req, res) => {

  const formData = new FormData();

  formData.append("image_file", fs.createReadStream(req.file.path));

  formData.append("size", "auto");

  try {

    const response = await fetch(
      "https://api.remove.bg/v1.0/removebg",
      {
        method: "POST",
        headers: {
          "X-Api-Key": process.env.REMOVE_BG_API_KEY
        },
        body: formData
      }
    );

    if (!response.ok) {

      const error = await response.text();

      return res.status(500).send(error);

    }

    const buffer = await response.buffer();

    res.type("image/png").send(buffer);

    fs.unlinkSync(req.file.path);

  } catch (err) {

    console.error(err);

    res.status(500).send("Background removal failed");

  }

});

/////////////////////////////////////////////////////////
// ERROR HANDLING
/////////////////////////////////////////////////////////

process.on("uncaughtException", err => {
  console.error("Uncaught Exception:", err);
});

process.on("unhandledRejection", err => {
  console.error("Unhandled Rejection:", err);
});

/////////////////////////////////////////////////////////
// START SERVER
/////////////////////////////////////////////////////////

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {

  console.log(`Server running on port ${PORT}`);

});