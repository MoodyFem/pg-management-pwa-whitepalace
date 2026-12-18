/**
 * Validation helpers for Indian phone numbers, flexible Government IDs,
 * and 12-digit UPI UTR transaction references.
 */

/**
 * Strips spaces, hyphens, parentheses, and leading +91 / 91 / 0,
 * then validates a 10-digit Indian mobile number starting with 6–9.
 * @param {string} phone
 * @returns {{valid: boolean, normalized: string, error?: string}}
 */
export function validateIndianPhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) {
    return { valid: false, normalized: '', error: 'Mobile number is required.' };
  }

  let digits = raw.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      normalized: digits,
      error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.'
    };
  }

  return { valid: true, normalized: digits };
}

/**
 * Validates flexible Government ID formats alongside photo/soft-copy KYC:
 * - AADHAAR_VID: 12-digit Aadhaar, 16-digit VID, or masked format (XXXX-XXXX-1234)
 * - PAN: 10-char PAN (ABCDE1234F)
 * - PASSPORT / DRIVING_LICENSE / VOTER_ID: alphanumeric 6–20 characters
 * @param {string} idType
 * @param {string} idValue
 * @returns {{valid: boolean, normalized: string, error?: string}}
 */
export function validateGovId(idType, idValue) {
  const raw = String(idValue || '').trim();
  if (!raw) {
    return { valid: false, normalized: '', error: 'Government ID number is required.' };
  }

  const normalizedType = String(idType || 'AADHAAR_VID')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');

  if (
    normalizedType === 'AADHAAR_VID' ||
    normalizedType === 'AADHAAR' ||
    normalizedType === 'VID'
  ) {
    const compact = raw.replace(/[\s-]/g, '');
    const isAadhaar = /^\d{12}$/.test(compact);
    const isVid = /^\d{16}$/.test(compact);
    const isMasked = /^[X*]{4}[-\s]?[X*]{4}[-\s]?\d{4}$/i.test(raw) || /^[X*]{8}\d{4}$/i.test(compact);

    if (!isAadhaar && !isVid && !isMasked) {
      return {
        valid: false,
        normalized: raw.toUpperCase(),
        error: 'Enter a 12-digit Aadhaar, 16-digit VID, or masked ID (e.g. XXXX-XXXX-1234).'
      };
    }
    return { valid: true, normalized: raw.toUpperCase() };
  }

  if (normalizedType === 'PAN') {
    const upper = raw.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(upper)) {
      return {
        valid: false,
        normalized: upper,
        error: 'Enter a valid 10-character PAN (e.g. ABCDE1234F).'
      };
    }
    return { valid: true, normalized: upper };
  }

  // PASSPORT, DRIVING_LICENSE, VOTER_ID, or other government-issued alphanumeric IDs
  const compactAlnum = raw.replace(/[\s\-/]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{6,20}$/.test(compactAlnum)) {
    return {
      valid: false,
      normalized: raw.toUpperCase(),
      error: 'ID must be 6–20 alphanumeric characters.'
    };
  }

  return { valid: true, normalized: raw.toUpperCase() };
}

/**
 * Validates a 12-digit numeric UPI UTR transaction reference.
 * @param {string} utr
 * @returns {{valid: boolean, normalized: string, error?: string}}
 */
export function validateUpiUtr(utr) {
  const compact = String(utr || '').replace(/\s+/g, '');
  if (!/^\d{12}$/.test(compact)) {
    return {
      valid: false,
      normalized: compact,
      error: 'UPI UTR must be exactly 12 numeric digits.'
    };
  }
  return { valid: true, normalized: compact };
}