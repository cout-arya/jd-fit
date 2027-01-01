const crypto = require('crypto');
const { logger } = require('./logger');

/**
 * Read a JWT secret from the environment.
 *
 * There is deliberately no hard-coded fallback: a default that is visible in
 * the repository would let anyone forge tokens. Without a configured secret we
 * sign with a random one, which is safe but logs everyone out on restart.
 */
function readSecret(name) {
    if (process.env[name]) return process.env[name];
    logger.warn(`${name} is not set. Using a temporary secret — all logins end when the server restarts.`);
    return crypto.randomBytes(48).toString('hex');
}

module.exports = {
    ACCESS_SECRET: readSecret('JWT_SECRET'),
    REFRESH_SECRET: readSecret('JWT_REFRESH_SECRET'),
};
