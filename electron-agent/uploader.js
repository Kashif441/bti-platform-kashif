const fs = require('fs');
const path = require('path');
const axios = require('axios');
const FormData = require('form-data');
const { agentHeaders } = require('./auth-headers');

// Explicit IPv4 127.0.0.1 prevents Windows Node.js ::1 IPv6 ECONNREFUSED
const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';
const BACKUP_ENDPOINT = `${BTI_API_BASE}/storage/backup`;

async function uploadBackupFile(filePath, userId, reason = 'Real-time endpoint download detection') {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File does not exist: ${filePath}`);
  }

  const form = new FormData();
  form.append('file', fs.createReadStream(filePath), path.basename(filePath));
  form.append('user_id', String(userId));
  form.append('reason', String(reason));

  console.log(`[UPLOADER] Streaming '${path.basename(filePath)}' to ${BACKUP_ENDPOINT} for user '${userId}'...`);

  const response = await axios.post(BACKUP_ENDPOINT, form, {
    headers: agentHeaders(form.getHeaders()),
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    timeout: 30000
  });

  return response.data;
}

module.exports = { uploadBackupFile, BACKUP_ENDPOINT };
