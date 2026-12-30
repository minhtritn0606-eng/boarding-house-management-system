const crypto = require('crypto');

let sharp = null;
try {
  sharp = require('sharp');
} catch {
  sharp = null;
}

/**
 * Ngưỡng khoảng cách Hamming tối đa (trên 64 bit) để coi 2 ảnh là trùng lặp thị giác.
 * - 0..4: ảnh gần như giống hệt (nén lại JPEG/WebP, đổi kích thước, đổi nhẹ độ sáng/màu)
 * - 5..8: tương đồng cao (>= 87.5%, cắt viền nhẹ hoặc thêm chữ/watermark nhỏ)
 */
const DHASH_MAX_HAMMING_DISTANCE = 8;
const HEX16_REGEX = /^[0-9a-f]{16}$/i;

/**
 * Trích xuất Buffer nhị phân từ chuỗi Base64 Data URL (hoặc nhận trực tiếp Buffer).
 * Không tự tải URL HTTP/HTTPS từ internet để tránh rủi ro SSRF và đảm bảo tốc độ kiểm duyệt.
 */
function extractImageBuffer(imageInput) {
  if (Buffer.isBuffer(imageInput)) {
    return imageInput.length > 0 ? imageInput : null;
  }
  const raw = String(imageInput || '').trim();
  if (!raw) return null;

  const base64Match = raw.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/i);
  if (!base64Match) return null;

  try {
    const payload = base64Match[1].replace(/\s+/g, '');
    const buf = Buffer.from(payload, 'base64');
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

/**
 * Lớp 1 — Mã băm SHA-256 cho nội dung ảnh (hỗ trợ cả Base64 Data URL lẫn đường dẫn URL).
 * - Nếu là Base64 Data URL: giải mã phần nhị phân rồi băm SHA-256 để ảnh tải lên lại dưới
 *   tiền tố MIME khác vẫn cho cùng 1 mã băm.
 * - Nếu là URL HTTP/HTTPS: chuẩn hóa bỏ các tham số cache-buster tạm thời rồi băm SHA-256.
 */
function computeImageHash(imageInput) {
  if (Buffer.isBuffer(imageInput)) {
    return imageInput.length > 0
      ? crypto.createHash('sha256').update(imageInput).digest('hex')
      : null;
  }

  const raw = String(imageInput || '').trim();
  if (!raw) return null;

  const buf = extractImageBuffer(raw);
  if (buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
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

/**
 * Lớp 2 — Mã băm thị giác Perceptual dHash 64-bit (16 ký tự hex).
 * Thu nhỏ ảnh về lưới xám 9x8 (sau khi chuẩn hóa xoay EXIF và loại bỏ kênh alpha),
 * so sánh từng cặp pixel liền kề theo chiều ngang: pixel(x, y) > pixel(x + 1, y).
 * Bền vững trước nén lại JPEG/WebP, thay đổi kích thước, chỉnh nhẹ độ sáng/màu hoặc cắt viền nhẹ.
 * Trả về null với ảnh URL ngoài, ảnh lỗi giải mã hoặc ảnh đơn sắc hoàn toàn (tránh dương tính giả).
 */
async function computePerceptualHash(imageInput) {
  if (!sharp) return null;
  const buf = extractImageBuffer(imageInput);
  if (!buf) return null;

  try {
    const raw = await sharp(buf, { failOn: 'none' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .greyscale()
      .resize(9, 8, { fit: 'fill', kernel: 'lanczos3' })
      .raw()
      .toBuffer();

    if (!raw || raw.length !== 72) return null;

    // Lọc ảnh một màu trơn (độ tương phản quá thấp) để tránh trùng dHash 0000000000000000 giả
    let minVal = 255;
    let maxVal = 0;
    for (let i = 0; i < 72; i++) {
      const v = raw[i];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (maxVal - minVal < 4) return null;

    let bits = 0n;
    for (let y = 0; y < 8; y++) {
      const rowOffset = y * 9;
      for (let x = 0; x < 8; x++) {
        bits = (bits << 1n) | (raw[rowOffset + x] > raw[rowOffset + x + 1] ? 1n : 0n);
      }
    }

    return bits.toString(16).padStart(16, '0');
  } catch {
    return null;
  }
}

/**
 * Tính đồng thời cả 2 lớp băm: SHA-256 (trùng tuyệt đối) + Perceptual dHash 64-bit (trùng thị giác).
 */
async function computeImageHashes(imageInput) {
  const sha256 = computeImageHash(imageInput);
  const dhash = await computePerceptualHash(imageInput);
  return { sha256, dhash };
}

/**
 * Tính khoảng cách Hamming (0..64) giữa 2 mã dHash 64-bit dạng chuỗi hex 16 ký tự.
 */
function hammingDistanceHex(hexA, hexB) {
  const a = String(hexA || '').trim();
  const b = String(hexB || '').trim();
  if (!HEX16_REGEX.test(a) || !HEX16_REGEX.test(b)) return 64;

  let xor = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let distance = 0;
  while (xor > 0n) {
    xor &= xor - 1n;
    distance += 1;
  }
  return distance;
}

/**
 * Quy đổi khoảng cách Hamming (0..64) sang phần trăm tương đồng thị giác (0..100%).
 */
function dhashSimilarityPercent(distance) {
  const clamped = Math.max(0, Math.min(64, Number(distance) || 0));
  return Math.round(((64 - clamped) / 64) * 100);
}

/**
 * Tìm danh sách bản ghi ảnh trùng lặp thị giác gần nhất theo post_id (sắp xếp theo khoảng cách tăng dần).
 */
function findPerceptualMatches(
  candidateDhashes,
  existingRows,
  maxDistance = DHASH_MAX_HAMMING_DISTANCE,
  limit = 5
) {
  const validCandidates = Array.from(
    new Set((candidateDhashes || []).filter((h) => HEX16_REGEX.test(String(h || '').trim())))
  );
  if (validCandidates.length === 0 || !Array.isArray(existingRows) || existingRows.length === 0) {
    return [];
  }

  const bestByPost = new Map();
  for (const row of existingRows) {
    const rowHash = row?.image_dhash;
    if (!rowHash || !HEX16_REGEX.test(String(rowHash).trim())) continue;

    let minDist = 64;
    for (const cand of validCandidates) {
      const dist = hammingDistanceHex(cand, rowHash);
      if (dist < minDist) minDist = dist;
      if (minDist === 0) break;
    }

    if (minDist <= maxDistance) {
      const postKey = row.post_id ?? row.id ?? rowHash;
      const existing = bestByPost.get(postKey);
      if (!existing || minDist < existing.distance) {
        bestByPost.set(postKey, {
          row,
          distance: minDist,
          similarityPercent: dhashSimilarityPercent(minDist),
        });
      }
    }
  }

  return Array.from(bestByPost.values())
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

module.exports = {
  DHASH_MAX_HAMMING_DISTANCE,
  extractImageBuffer,
  computeImageHash,
  computePerceptualHash,
  computeImageHashes,
  hammingDistanceHex,
  dhashSimilarityPercent,
  findPerceptualMatches,
};
