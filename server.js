console.log('Server starting...');
require('dotenv').config();
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const fetch = require('node-fetch');
const FormData = require('form-data');

const app = express();
const upload = multer({ dest: 'uploads/' });
app.use(cors());
app.use(express.static('public'));
if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');
if (!fs.existsSync('processed')) fs.mkdirSync('processed');

// Image convert, resize, compress endpoint
app.post('/api/image-process', upload.single('image'), async (req, res) => {
  try {
    const { format, width, height, quality } = req.body;
    const inputPath = req.file.path;
    const outputPath = `processed/${Date.now()}_${req.file.originalname}.${format}`;

    let image = sharp(inputPath);

    if (width || height) {
      image = image.resize(parseInt(width) || null, parseInt(height) || null);
    }
    if (format === 'jpeg' || format === 'jpg') {
      image = image.jpeg({ quality: parseInt(quality) || 80 });
    } else if (format === 'png') {
      image = image.png({ quality: parseInt(quality) || 80 });
    } else {
      image = image.toFormat(format);
    }

    await image.toFile(outputPath);
    fs.unlinkSync(inputPath);
    res.download(outputPath, () => fs.unlinkSync(outputPath));
  } catch (error) {
    res.status(500).send('Error processing image');
  }
});

// Image to PDF endpoint
app.post('/api/image-to-pdf', upload.array('images'), (req, res) => {
  try {
    const outputPDF = `processed/${Date.now()}_output.pdf`;
    const doc = new PDFDocument();
    const stream = fs.createWriteStream(outputPDF);
    doc.pipe(stream);

    req.files.forEach((file, idx) => {
      if (idx > 0) doc.addPage();
      doc.image(file.path, { fit: [500, 700], align: 'center', valign: 'center' });
      fs.unlinkSync(file.path);
    });

    doc.end();

    stream.on('finish', () => {
      res.download(outputPDF, () => fs.unlinkSync(outputPDF));
    });
  } catch (error) {
    res.status(500).send('Error converting to PDF');
  }
});

// Basic file transfer endpoint (upload and immediate download simulation)
app.post('/api/file-transfer', upload.single('file'), (req, res) => {
  res.download(req.file.path, req.file.originalname, (err) => {
    fs.unlinkSync(req.file.path);
  });
});

// Background remover endpoint
app.post('/api/remove-bg', upload.single('image'), async (req, res) => {
  const formData = new FormData();
  formData.append('image_file', fs.createReadStream(req.file.path));
  formData.append('size', 'auto');

  try {
    const response = await fetch('https://api.remove.bg/v1.0/removebg', {
      method: 'POST',
      headers: { 'X-Api-Key': process.env.REMOVE_BG_API_KEY },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(500).send('Background removal failed: ' + errorText);
    }

    const buffer = await response.buffer();
    res.type('image/png').send(buffer);
    fs.unlinkSync(req.file.path);
  } catch (error) {
    res.status(500).send('Background removal failed');
  }
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err);
});
