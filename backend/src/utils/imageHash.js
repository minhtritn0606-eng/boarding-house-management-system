const crypto = require('crypto');

/**
 * Tính mã băm SHA-256 cho nội dung ảnh (hỗ trợ cả Base64 Data URL lẫn đường dẫn URL).
 * - Nếu là Base64 Data URL (data:image/...;base64,...): giải mã phần nhị phân rồi băm SHA-256
 *   để kể cả ảnh được tải lên lại dưới định dạng/tiền tố khác vẫn cho cùng 1 mã băm.
 * - Nếu là URL HTTP/HTTPS: chuẩn hóa bỏ các tham số cache-buster tạm thời rồi băm SHA-256.
 */
function computeImageHash(imageInput) {
  const raw = String(imageInput || '').trim();
  if (!raw) return null;

  const base64Match = raw.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/i);
  if (base64Match) {
    try {
      const payload = base64Match[1].replace(/\s+/g, '');
      const buf = Buffer.from(payload, 'base64');
      if (buf.length > 0) {
        return crypto.createHash('sha256').update(buf).digest('hex');
      }
    } catch {
      // Fallback sang băm chuỗi thô
    }
  }

  let normalized = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      for (const transientKey of ['t', 'ts', 'v', '_', 'cb', 'cache']) {
        parsed.searchParams.delete(transientKey);
      }
      normalized = parsed.toString();
    } catch {
      normalized = raw;
    }
  }

  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

module.exports = {
  computeImageHash,
};
