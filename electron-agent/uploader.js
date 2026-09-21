const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

async function uploadFile(filePath, employeeInfo, actionType) {
  try {
    const form = new FormData();
    form.append('file', fs.createReadStream(filePath));
    form.append('user_id', employeeInfo.name || "U001");
    form.append('reason', actionType);

    const res = await axios.post('http://localhost:8000/api/v1/storage/backup', form, {
      headers: form.getHeaders(),
      maxContentLength: Infinity,
      maxBodyLength: Infinity
    });
    console.log(`Successfully uploaded: ${filePath}`);
  } catch (err) {
    console.error(`Failed to upload ${filePath}:`, err.message);
  }
}

module.exports = { uploadFile };
