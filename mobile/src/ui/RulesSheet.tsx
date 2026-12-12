// "How scoring works": the rules pop-up behind the info button on the leaderboard.
// One rule per ruled row, like the printed rules inside a memo book's cover (look: InfoSheet).
import { RULES } from '@/lib/rules';
import { InfoSheet } from './InfoSheet';

const time = `${((RULES.pingLocalTime.hour + 11) % 12) + 1}:${String(RULES.pingLocalTime.minute).padStart(2, '0')} ${RULES.pingLocalTime.hour < 12 ? 'AM' : 'PM'}`;

const ITEMS: [string, string][] = [
  ['Check-in', `Once a day at ${time}, your time. You have ${RULES.pingWindowMin} minutes to check in.`],
  ['Points', "One point per mile, as the crow flies, from where you are to the nearest McDonald's."],
  ['Where it counts', 'Only check-ins in the lower 48 score on the leaderboard.'],
  ['Home zone', `Within ${RULES.homeRadiusMi} miles of your home pin scores zero and pauses your streak without breaking it.`],
  ['Passport', "Outside the lower 48: no points, but it keeps your streak going and earns Extra Fries."],
  ['Extra Fries', `A bonus check-in you can use any time. Earn one every ${RULES.friesPerCredits} check-ins away from home, twice as fast on a ${RULES.doubleCreditStreak}-day streak. Missing a check-in sends your progress back to 0. Each lasts ${RULES.friesTtlDays / 7} weeks.`],
  ['No service', `Check in or tick a spot anyway. It's saved on your phone and counts for when you checked in, once you're back in service within ${RULES.lateUploadDays} days.`],
  ['Staying on the board', `Go ${RULES.boardInactiveDays} days without a check-in and you drop off the leaderboard. Your points are kept, and your next check-in puts you back.`],
  ['Seasons', 'The board resets on Mar 1, Jun 1, Sep 1 and Dec 1.'],
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return <InfoSheet visible={visible} title="How scoring works" items={ITEMS} onClose={onClose} />;
}
