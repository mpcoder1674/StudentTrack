const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const uploadDirectory = path.join(__dirname, '..', 'uploads');
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.zip']);

function safeName(value) {
  return path.basename(String(value || 'file'))
    .replace(/[\r\n"\\/]/g, '_')
    .slice(0, 140) || 'file';
}

async function storeUpload(file) {
  if (!file?.name || !file?.data) throw new Error('Choose a file to upload');
  const originalName = safeName(file.name);
  const extension = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) throw new Error('File type not supported. Use PDF, Office, text, image, or ZIP files');
  const match = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(file.data));
  if (!match) throw new Error('The uploaded file could not be read');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error('Each file must be smaller than 10 MB');
  await fs.mkdir(uploadDirectory, { recursive: true });
  const storageName = `${crypto.randomUUID()}${extension}`;
  await fs.writeFile(path.join(uploadDirectory, storageName), bytes, { flag: 'wx' });
  return {
    storageName,
    originalName,
    mimeType: match[1],
    size: bytes.length
  };
}

async function deleteStoredUpload(storageName) {
  if (!storageName || path.basename(storageName) !== storageName) return;
  await fs.unlink(path.join(uploadDirectory, storageName)).catch(() => {});
}

function uploadPath(storageName) {
  if (!storageName || path.basename(storageName) !== storageName) return null;
  return path.join(uploadDirectory, storageName);
}

module.exports = { storeUpload, deleteStoredUpload, uploadPath, safeName, MAX_FILE_BYTES };
