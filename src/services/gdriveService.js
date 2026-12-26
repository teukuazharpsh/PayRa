const fs = require('node:fs');
const crypto = require('node:crypto');

function getGdriveConfig(env = process.env) {
  return {
    clientId: (env.GDRIVE_CLIENT_ID || '').trim(),
    clientSecret: (env.GDRIVE_CLIENT_SECRET || '').trim(),
    refreshToken: (env.GDRIVE_REFRESH_TOKEN || '').trim(),
    folderId: (env.GDRIVE_FOLDER_ID || '').trim()
  };
}

function isGdriveConfigured(config = getGdriveConfig()) {
  return Boolean(config.clientId && config.clientSecret && config.refreshToken);
}

async function getAccessToken(config = getGdriveConfig(), fetchFn = fetch) {
  if (!isGdriveConfigured(config)) {
    throw new Error('Konfigurasi Google Drive API belum lengkap di .env.');
  }

  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token'
    })
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(
      `Gagal mendapatkan token Google Drive: ${data.error_description || data.error || res.status}`
    );
  }

  return data.access_token;
}

async function uploadBackupToGdrive(
  filePath,
  fileName,
  config = getGdriveConfig(),
  fetchFn = fetch
) {
  const accessToken = await getAccessToken(config, fetchFn);
  const fileBuffer = fs.readFileSync(filePath);

  const metadata = { name: fileName };
  if (config.folderId) {
    metadata.parents = [config.folderId];
  }

  const boundary = `payra_${crypto.randomBytes(12).toString('hex')}`;
  const partMeta = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`
  );
  const partFileHeader = Buffer.from(
    `--${boundary}\r\nContent-Type: application/x-sqlite3\r\n\r\n`
  );
  const partEnd = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([partMeta, partFileHeader, fileBuffer, partEnd]);

  const res = await fetchFn(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,size',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': `multipart/related; boundary=${boundary}`
      },
      body
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      `Gagal mengunggah backup ke Google Drive: ${(data.error && data.error.message) || res.status}`
    );
  }

  return data;
}

async function listBackupsFromGdrive(config = getGdriveConfig(), fetchFn = fetch) {
  const accessToken = await getAccessToken(config, fetchFn);

  const qParts = ["trashed = false", "name contains 'payra-'"];
  if (config.folderId) {
    qParts.push(`'${config.folderId.replace(/'/g, "\\'")}' in parents`);
  }

  const params = new URLSearchParams({
    q: qParts.join(' and '),
    orderBy: 'createdTime desc',
    pageSize: '10',
    fields: 'files(id,name,createdTime,size)'
  });

  const res = await fetchFn(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    {
      headers: { authorization: `Bearer ${accessToken}` }
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      `Gagal mengambil daftar backup Google Drive: ${(data.error && data.error.message) || res.status}`
    );
  }

  return data.files || [];
}

async function downloadBackupFromGdrive(
  fileId,
  destPath,
  config = getGdriveConfig(),
  fetchFn = fetch
) {
  if (typeof fileId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    throw new Error('ID berkas Google Drive tidak valid.');
  }

  const accessToken = await getAccessToken(config, fetchFn);
  const res = await fetchFn(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    {
      headers: { authorization: `Bearer ${accessToken}` }
    }
  );

  if (!res.ok) {
    throw new Error(`Gagal mengunduh backup dari Google Drive (HTTP ${res.status}).`);
  }

  const arrayBuffer = await res.arrayBuffer();
  fs.writeFileSync(destPath, Buffer.from(arrayBuffer));
  return destPath;
}

module.exports = {
  getGdriveConfig,
  isGdriveConfigured,
  getAccessToken,
  uploadBackupToGdrive,
  listBackupsFromGdrive,
  downloadBackupFromGdrive
};
