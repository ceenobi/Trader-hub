import crypto from "node:crypto";

export const generateOTP = (): string => {
	// Cryptographically secure 6-digit code (inclusive 100000–999999).
	return crypto.randomInt(100000, 1000000).toString();
};

/** Constant-time string comparison for secrets such as the cron header. */
export const timingSafeStringEqual = (left: string, right: string): boolean => {
	const a = Buffer.from(left);
	const b = Buffer.from(right);
	return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Calculate OTP expiry (15 minutes from now)
export const getOtpExpiry = (): Date => {
	return new Date(Date.now() + 15 * 60 * 1000);
};

// Generate a cryptographically secure reset token
export const generateResetToken = (): string => {
	return crypto.randomBytes(32).toString("hex");
};

// Hash a reset token for secure storage
export const hashToken = (token: string): string => {
	return crypto.createHash("sha256").update(token).digest("hex");
};

// Calculate token expiry (default 15 minutes from now)
export const getTokenExpiry = (minutes: number = 15): Date => {
	return new Date(Date.now() + minutes * 60 * 1000);
};