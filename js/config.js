// Deployment configuration.
export const CONFIG = {
  APP_NAME: 'Poultry Munshi',
  APP_VERSION: '1.0.0',
  SCHEMA_VERSION: 1,
  BACKUP_VERSION: 1,
  // Login API: POST {AUTH_API_BASE}/login  { username, password, deviceId } -> { token, expiresAt, username }.
  // Accounts are created on the eposwala server. The server must allow this app's origin (CORS).
  AUTH_API_BASE: 'https://eposwala.com/api',
  SUPPORT_PHONE: '0302-8863131',
  // Country calling code used to turn local numbers (03xx…) into WhatsApp numbers (923xx…).
  DEFAULT_COUNTRY_CODE: '92',
};
