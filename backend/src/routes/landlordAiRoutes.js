const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middlewares/authMiddleware');
const { askLandlordAssistantHandler } = require('../controllers/landlordAiController');

router.post('/ask', authenticateToken, askLandlordAssistantHandler);

module.exports = router;
