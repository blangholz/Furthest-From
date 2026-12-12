// Check-ins with no cell service are saved on the phone and sent when service returns.
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
const mockSubmit = jest.fn();
jest.mock('../api', () => ({
  ...jest.requireActual('../api/types'),
  api: { submitLog: (p: unknown) => mockSubmit(p) },
}));
jest.mock('../stores', () => ({ storeIndex: () => ({ nearest: () => ({ mi: 87.25 }) }) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '../api';
import { describeFlush, flushQueue, pendingLogs, stopRetrying, submitOrQueue } from '../offline-queue';

const ok = (p: { kind: string }) => ({ logId: 1, kind: p.kind, zone: 'scoring', distanceMi: 87.25, points: 87.25, regionName: 'Nevada', season: 'Winter', streak: 1, extraFriesEarned: 0 });

beforeEach(async () => {
  mockSubmit.mockReset();
  await AsyncStorage.clear();
});
afterEach(() => stopRetrying());

it('sends right away when there is service', async () => {
  mockSubmit.mockImplementation(async (p) => ok(p));
  const out = await submitOrQueue({ lat: 39.5, lon: -117, kind: 'ping' });
  expect(out.queued).toBe(false);
  expect(await pendingLogs()).toHaveLength(0);
  expect(mockSubmit.mock.calls[0][0].clientId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

it('saves the check-in with its time, place and id when there is no service', async () => {
  mockSubmit.mockRejectedValue(new ApiError('network', 'Network request failed'));
  const out = await submitOrQueue({ lat: 39.5, lon: -117, kind: 'extreme', extremeId: 7 });
  expect(out.queued).toBe(true);
  const [it] = await pendingLogs();
  expect(it).toMatchObject({ lat: 39.5, lon: -117, kind: 'extreme', extremeId: 7, estimateMi: 87.25 });
  expect(Date.now() - new Date(it.loggedAt).getTime()).toBeLessThan(5000);
});

it('does not save a check-in the server refuses (window closed)', async () => {
  mockSubmit.mockRejectedValue(new ApiError('no_open_ping'));
  await expect(submitOrQueue({ lat: 39.5, lon: -117, kind: 'ping' })).rejects.toThrow('no_open_ping');
  expect(await pendingLogs()).toHaveLength(0);
});

it('sends saved check-ins oldest first with the same id and time, once service is back', async () => {
  mockSubmit.mockRejectedValue(new ApiError('network'));
  await submitOrQueue({ lat: 1, lon: 1, kind: 'ping' });
  await new Promise((r) => setTimeout(r, 5));
  await submitOrQueue({ lat: 2, lon: 2, kind: 'extreme', extremeId: 3 });
  const saved = await pendingLogs();
  mockSubmit.mockReset().mockImplementation(async (p) => ok(p));
  const { sent, refused } = await flushQueue();
  expect(refused).toHaveLength(0);
  expect(sent.map((s) => s.item.lat)).toEqual([1, 2]);
  expect(mockSubmit.mock.calls.map((c) => c[0].clientId)).toEqual(saved.map((s) => s.clientId));
  expect(mockSubmit.mock.calls[0][0].loggedAt).toBe(saved[0].loggedAt);
  expect(await pendingLogs()).toHaveLength(0);
});

it('keeps them while there is still no service, and drops ones refused for good', async () => {
  mockSubmit.mockRejectedValue(new ApiError('network'));
  await submitOrQueue({ lat: 1, lon: 1, kind: 'ping' });
  await new Promise((r) => setTimeout(r, 5));
  await submitOrQueue({ lat: 2, lon: 2, kind: 'ping' });
  expect((await flushQueue()).sent).toHaveLength(0);
  expect(await pendingLogs()).toHaveLength(2);
  mockSubmit.mockReset().mockRejectedValueOnce(new ApiError('too_late')).mockImplementation(async (p) => ok(p));
  const r = await flushQueue();
  expect(r.refused.map((x) => x.code)).toEqual(['too_late']);
  expect(r.sent).toHaveLength(1);
  expect(await pendingLogs()).toHaveLength(0);
  const msg = describeFlush(r)!;
  expect(msg.body).toContain("couldn't count: it was more than a week old");
  expect(msg.body).toContain('counted: 87.3 mi, +87.3 points');
});
