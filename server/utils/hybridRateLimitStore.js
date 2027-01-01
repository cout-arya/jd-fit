const { MemoryStore } = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const { getClient, isRedisAvailable } = require('./redisClient');

/**
 * Rate-limit store that prefers Redis but transparently falls back to memory.
 * Availability is checked on every request, so limits keep working during a
 * Redis outage and move back to Redis once it reconnects.
 */
class HybridRateLimitStore {
    constructor(name) {
        // express-rate-limit reads this to tell the limiters apart
        this.prefix = `rl:${name}:`;
        this.memory = new MemoryStore();
        this.redis = new RedisStore({
            sendCommand: (...args) => getClient().call(...args),
            prefix: this.prefix,
        });
        this.redisReady = false;
        // Keys are shared across instances when Redis is up.
        this.localKeys = false;
    }

    init(options) {
        this.options = options;
        this.memory.init(options);
    }

    /**
     * Run an operation against Redis, or against memory if Redis is down.
     * RedisStore.init loads Lua scripts through Redis, so it has to wait until
     * the connection is up.
     */
    async run(operation) {
        if (isRedisAvailable()) {
            try {
                if (!this.redisReady) {
                    await this.redis.init(this.options);
                    this.redisReady = true;
                }
                return await operation(this.redis);
            } catch {
                this.redisReady = false;
            }
        }
        return operation(this.memory);
    }

    increment(key) {
        return this.run(store => store.increment(key));
    }

    decrement(key) {
        return this.run(store => store.decrement(key));
    }

    resetKey(key) {
        return this.run(store => store.resetKey(key));
    }

    get(key) {
        return this.run(store => store.get(key));
    }
}

module.exports = HybridRateLimitStore;
