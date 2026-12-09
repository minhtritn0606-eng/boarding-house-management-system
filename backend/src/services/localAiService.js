/**
 * Client kết nối tới Microservice AI tự huấn luyện (Python FastAPI + scikit-learn)
 * Không phụ thuộc API bên thứ 3 (Gemini / OpenAI).
 */
const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

async function postJson(path, body, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${AI_SERVICE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`AI Service HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function moderateWithLocalAI({ title, description, price, area, district, roomType, amenities }) {
  try {
    return await postJson('/api/ai/moderate', {
      title: title || '',
      description: description || '',
      price: Number(price) || 0,
      area: Number(area) || 20,
      district: district || 'Liên Chiểu',
      roomType: roomType || 'private',
      amenities: amenities || '',
    });
  } catch (err) {
    console.warn('[Local AI Service] Moderation skipped (service offline or timeout):', err.message);
    return null;
  }
}

async function predictRoomPriceWithLocalAI({ district, roomType, area, amenities }) {
  try {
    return await postJson('/api/ai/predict-price', {
      district: district || 'Liên Chiểu',
      roomType: roomType || 'private',
      area: Number(area) || 20,
      amenities: amenities || '',
    });
  } catch (err) {
    console.warn('[Local AI Service] Price prediction skipped:', err.message);
    return null;
  }
}

async function analyzeChatWithLocalAI({ message, rooms, topK = 5 }) {
  try {
    const compactRooms = (rooms || []).map((r) => ({
      id: Number(r.id),
      title: String(r.title || ''),
      description: String(r.description || '').slice(0, 300),
      price: Number(r.price) || 0,
      area: Number(r.area) || 20,
      district: String(r.house_district || r.district || ''),
      address: String(r.house_address || r.address || ''),
      amenities: Array.isArray(r.amenities) ? r.amenities.join(', ') : String(r.amenities || ''),
    }));
    return await postJson('/api/ai/chat-analyze', {
      message,
      rooms: compactRooms,
      topK,
    });
  } catch (err) {
    console.warn('[Local AI Service] Chat analysis skipped (service offline or timeout):', err.message);
    return null;
  }
}

async function batchReadMetersWithLocalAI({ images, rooms }) {
  try {
    return await postJson(
      '/api/ai/batch-read-meters',
      {
        images: Array.isArray(images) ? images : [],
        rooms: Array.isArray(rooms) ? rooms : [],
      },
      120000
    );
  } catch (err) {
    console.warn('[Local AI Service] Batch meter OCR failed:', err.name, err.message);
    return null;
  }
}

module.exports = {
  moderateWithLocalAI,
  predictRoomPriceWithLocalAI,
  analyzeChatWithLocalAI,
  batchReadMetersWithLocalAI,
};
