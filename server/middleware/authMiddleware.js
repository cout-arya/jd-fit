const jwt = require('jsonwebtoken');
const { ACCESS_SECRET } = require('../utils/jwtSecrets');

/**
 * JWT authentication middleware.
 * Validates the Bearer token and attaches its payload as `req.user`.
 */
const authMiddleware = (req, res, next) => {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
        return res.status(401).json({ error: 'No token, authorization denied' });
    }

    try {
        req.user = jwt.verify(token, ACCESS_SECRET);
    } catch {
        return res.status(401).json({ error: 'Token is not valid' });
    }
    next();
};

module.exports = authMiddleware;
