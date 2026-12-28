const express = require('express');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');
const { askLandlordAssistantHandler } = require('../controllers/landlordAiController');

router.post('/ask', authenticateToken, authorizeRoles('landlord', 'admin'), askLandlordAssistantHandler);

module.exports = router;
