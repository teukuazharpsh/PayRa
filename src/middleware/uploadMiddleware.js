const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

function parseMultipartSingleFile(fieldName, maxBytes = MAX_UPLOAD_BYTES) {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    const match = contentType.match(/multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!match) {
      return next();
    }

    const boundary = match[1] || match[2];
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        req.destroy();
        res.status(413).send('Ukuran berkas melebihi batas maksimal 50 MB.');
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const bodyBuf = Buffer.concat(chunks);
      const boundaryBuf = Buffer.from(`--${boundary}`);
      const crlfCrlf = Buffer.from('\r\n\r\n');

      req.body = req.body || {};
      req.file = null;

      let pos = bodyBuf.indexOf(boundaryBuf);
      while (pos !== -1) {
        const partStart = pos + boundaryBuf.length;
        if (bodyBuf.slice(partStart, partStart + 2).toString() === '--') {
          break;
        }
        const headerStart = partStart + 2; // skip \r\n
        const headerEnd = bodyBuf.indexOf(crlfCrlf, headerStart);
        if (headerEnd === -1) break;

        const headersStr = bodyBuf.slice(headerStart, headerEnd).toString('utf8');
        const contentStart = headerEnd + 4;
        const nextBoundary = bodyBuf.indexOf(boundaryBuf, contentStart);
        if (nextBoundary === -1) break;

        // trim trailing \r\n before boundary
        const contentEnd = nextBoundary - 2;
        const partData = bodyBuf.slice(contentStart, contentEnd);

        const nameMatch = headersStr.match(/name="([^"]+)"/);
        const filenameMatch = headersStr.match(/filename="([^"]*)"/);
        if (nameMatch) {
          const name = nameMatch[1];
          if (filenameMatch) {
            if (name === fieldName && filenameMatch[1]) {
              req.file = {
                fieldname: name,
                originalname: filenameMatch[1],
                buffer: partData
              };
            }
          } else {
            req.body[name] = partData.toString('utf8');
          }
        }

        pos = nextBoundary;
      }

      next();
    });

    req.on('error', (err) => {
      if (!aborted) next(err);
    });
  };
}

module.exports = {
  parseMultipartSingleFile
};
