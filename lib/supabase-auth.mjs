import { createHash } from 'node:crypto';
import { fail } from './store.mjs';

// Supabase authenticates Google; Orbit owns approval, roles and revocable sessions.
export function createSupabaseAuth({ url, key, request = fetch }) {
  fail(!url || !key, 'Supabase URL and publishable key are required.');
  const base = new URL(url);
  fail(base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash,
    'SUPABASE_URL must be an HTTPS project origin.');
  fail(!key.startsWith('sb_publishable_'), 'Use a Supabase publishable key, not a secret key.');
  async function api(path, options = {}) {
    const response = await request(`${base.origin}/auth/v1${path}`, {
      ...options, headers: { apikey: key, 'Content-Type': 'application/json', ...options.headers },
      signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    fail(!response.ok, 'Supabase sign-in could not be verified. Please try again.', 502);
    return response.json();
  }
  return {
    authorize(callback, verifier) {
      const params = new URLSearchParams({ provider: 'google', redirect_to: callback,
        scopes: 'openid email profile', code_challenge_method: 's256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url') });
      return `${base.origin}/auth/v1/authorize?${params}`;
    },
    async exchange(code, verifier) {
      const tokens = await api('/token?grant_type=pkce', {
        method: 'POST', body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
      });
      fail(!tokens.access_token, 'Supabase sign-in could not be verified.', 502);
      const user = await api('/user', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      const identity = user.identities?.find(x => x.provider === 'google');
      const data = identity?.identity_data;
      // identity_data is provider-supplied; user_metadata must never assign privileges.
      const sub = identity?.provider_id || data?.sub;
      fail(!user.id || user.is_anonymous || !user.email_confirmed_at || !sub || !data?.email || data.email_verified !== true,
        'A verified Google identity is required.', 403);
      return { sub, email: data.email, name: data.full_name || data.name || data.email };
    },
  };
}
