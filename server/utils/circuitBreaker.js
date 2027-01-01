/**
 * Stops calling a service that keeps failing, so users get an answer at once
 * instead of waiting for one timeout after another.
 *
 * After `failureLimit` failures in a row all calls fail immediately for
 * `cooldownMs`. Then calls go through again, and the first failure among them
 * starts the next cooldown.
 */
class CircuitBreaker {
    /**
     * @param {Object} options
     * @param {number} options.failureLimit
     * @param {number} options.cooldownMs
     * @param {(error: Error) => boolean} options.isOutage - Whether an error means the service is down
     * @param {() => void} [options.onOpen]
     */
    constructor({ failureLimit, cooldownMs, isOutage, onOpen = () => {} }) {
        Object.assign(this, { failureLimit, cooldownMs, isOutage, onOpen });
        this.reset();
    }

    reset() {
        this.failures = 0;
        this.openUntil = 0;
    }

    async run(operation) {
        if (Date.now() < this.openUntil) {
            throw new Error('Skipped: the service failed repeatedly and is being given time to recover');
        }

        try {
            const result = await operation();
            this.reset();
            return result;
        } catch (error) {
            if (!this.isOutage(error)) {
                this.reset(); // it answered, so it is up
            } else if (++this.failures >= this.failureLimit && Date.now() >= this.openUntil) {
                this.openUntil = Date.now() + this.cooldownMs;
                this.onOpen();
            }
            throw error;
        }
    }
}

module.exports = CircuitBreaker;
