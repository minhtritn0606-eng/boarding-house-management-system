require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { testConnection, ensureProfessionalIdSequences, ensureLandlordsUniqueConstraint } = require('./config/database');
const authRoutes = require('./routes/authRoutes');
const houseRoutes = require('./routes/houseRoutes');
const roomRoutes = require('./routes/roomRoutes');
const tenantRoutes = require('./routes/tenantRoutes');
const contractRoutes = require('./routes/contractRoutes');
const billRoutes = require('./routes/billRoutes');
const adminRoutes = require('./routes/adminRoutes');
const chatbotRoutes = require('./routes/chatbotRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const postRoutes = require('./routes/postRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const landlordAiRoutes = require('./routes/landlordAiRoutes');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.get('/', (req, res) => {
  res.json({ message: 'Boarding House API is running' });
});

app.get('/health', async (req, res) => {
  const dbStatus = await testConnection();

  res.json({
    status: 'ok',
    message: 'Backend is healthy',
    database: dbStatus,
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/houses', houseRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/contracts', contractRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/landlord-ai', landlordAiRoutes);

// 404 JSON fallback cho các API không tồn tại
app.use((req, res) => {
  res.status(404).json({ message: `Không tìm thấy đường dẫn ${req.method} ${req.originalUrl}` });
});

// Global error-handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Dữ liệu JSON gửi lên không hợp lệ' });
  }
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({
      message: 'Tổng dung lượng ảnh gửi lên vượt giới hạn (50MB). Vui lòng giảm số lượng ảnh mỗi đợt quét.',
    });
  }
  return res.status(err.status || 500).json({
    message: err.message || 'Đã xảy ra lỗi hệ thống',
  });
});

if (require.main === module) {
  app.listen(PORT, async () => {
    console.log(`Server is running on port ${PORT}`);

    const dbStatus = await testConnection();
    if (dbStatus.connected) {
      console.log('MySQL connection successful');
      await ensureProfessionalIdSequences();
      await ensureLandlordsUniqueConstraint();
    } else {
      console.log(`MySQL connection failed: ${dbStatus.error}`);
    }
  });
}

module.exports = app;
