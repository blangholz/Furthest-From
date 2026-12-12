import { Alert, Share } from 'react-native';
import { api, errorText } from './api';
import { config, features } from './config';

export const PENDING_INVITE_KEY = 'fff-pending-invite';

/** Opens the share sheet with an invite: a personal invite link when friends are on (v2), else the beta link. */
export async function shareInvite() {
  try {
    if (!features.friends) {
      await Share.share({
        message:
          "Did you know the furthest you can get from a McDonald's in the lower 48 is 119.8 miles? " +
          `Join me on McFarthest to compete for who spends the most time furthest from McDonald's ${config.betaUrl}`,
      });
      return;
    }
    const code = await api.createInvite();
    await Share.share({ message: `Play McFarthest with me: ${config.webUrl}/i/${code}` });
  } catch (e) {
    Alert.alert('Hmm', errorText(e));
  }
}
