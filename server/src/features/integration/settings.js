/** Address and credentials of the device platform. */
import { IntegrationSettings } from '../../models/index.js';
import { decrypt } from '../../core/secrets.js';

const EMPTY = { baseUrl: '', authType: 'Bearer Token', tokenTail: '', frequency: 5, enabled: false, lastSuccessAt: null, received: 0, processed: 0, failed: 0, duplicates: 0 };
/** Stored settings, or switched-off defaults before the first save. Includes tokenCipher: never send this object to the client. */
export const loadSettings = async () => (await IntegrationSettings.findById('default').select('+tokenCipher').lean()) || EMPTY;

/** For adapters: { baseUrl, authType, token }. token is null when none is stored or it cannot be decrypted. */
export async function connectionSettings() {
  const s = await loadSettings(); let token = null;
  try { token = s.tokenCipher ? decrypt(s.tokenCipher) : null; } catch { console.error('The stored device API token cannot be decrypted. Was SECRETS_KEY changed? Enter the token again.'); }
  return { baseUrl: s.baseUrl, authType: s.authType, token };
}
