import { demoMode } from '../config';
import { supabase } from '../supabase';
import { demoApi } from './demo-api';
import { withOfflineCache } from './offline-cache';
import { supabaseApi } from './supabase-api';
import type { Api } from './types';

// The signed-in player's id, read from the saved session (works with no connection).
const sessionUser = async () => (await supabase!.auth.getSession()).data.session?.user.id ?? null;

export const api: Api = demoMode || !supabase ? demoApi : withOfflineCache(supabaseApi(supabase), sessionUser);
export { demoApi };
export * from './types';
