// With no service the app opens on the last saved status and spot list.
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import AsyncStorage from '@react-native-async-storage/async-storage';
import { withOfflineCache } from '../api/offline-cache';
import { ApiError, type Api } from '../api/types';

const base = { mode: 'supabase', status: jest.fn(), spots: jest.fn() } as unknown as Api & { status: jest.Mock; spots: jest.Mock };
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  await AsyncStorage.clear();
  base.status.mockReset();
  base.spots.mockReset();
});

it('answers with the last saved status, marked, when the server can\'t be reached', async () => {
  const api = withOfflineCache(base, async () => 'u1');
  base.status.mockResolvedValueOnce({ onboarded: true, streak: 4 }).mockRejectedValue(new ApiError('network'));
  await api.status();
  await settle();
  const s = await api.status();
  expect(s).toMatchObject({ onboarded: true, streak: 4 });
  expect(s.cachedAt).toBeTruthy();
});

it('keeps each player\'s saved status apart', async () => {
  base.status.mockResolvedValueOnce({ streak: 4 }).mockRejectedValue(new ApiError('network'));
  await withOfflineCache(base, async () => 'u1').status();
  await settle();
  await expect(withOfflineCache(base, async () => 'u2').status()).rejects.toThrow('network');
});

it('passes other errors through', async () => {
  const api = withOfflineCache(base, async () => 'u1');
  base.spots.mockResolvedValueOnce([{ id: 1 }]).mockRejectedValue(new ApiError('not_signed_in'));
  await api.spots();
  await settle();
  await expect(api.spots()).rejects.toThrow('not_signed_in');
});
