'use strict';

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isValidPhone(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim().replace(/[\s().-]/g, '');
  return /^\+?[1-9]\d{6,14}$/.test(normalized);
}

function isValidAddress(value) {
  return typeof value === 'string' && value.trim().length >= 5 &&
    value.trim().length <= 300 && !/[\u0000-\u001f\u007f]/.test(value);
}

function isValidHttpsImage(value) {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isValidPersonName(value, maxLength = 100) {
  return typeof value === 'string' && value.trim().length >= 3 &&
    value.trim().length <= maxLength && !/[\u0000-\u001f\u007f]/.test(value);
}

module.exports = { isValidEmail, isValidPhone, isValidAddress, isValidHttpsImage, isValidPersonName };
