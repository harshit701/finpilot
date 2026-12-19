// The e2e suites register and log in many accounts from one address, far
// more than a real person would. The per-address limits are raised here so
// those suites are not throttled; the rate-limit tests set them back down.
process.env.REGISTER_IP_LIMIT ??= '100000';
process.env.LOGIN_IP_LIMIT ??= '100000';
