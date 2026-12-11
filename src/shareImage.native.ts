import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import type { ImageModules } from './shareImage';

export type { ImageModules };

let loaded: ImageModules | null | undefined;

interface DirectShare {
  default: {
    isPackageInstalled: (name: string) => Promise<{ isInstalled: boolean }>;
    shareSingle: (options: { social: string; url: string; type: string }) => Promise<{ success: boolean }>;
  };
}

/** Sending a picture to one named app; undefined if this build doesn't have the piece for it. */
function loadShareToApp(): ImageModules['shareToApp'] {
  try {
    if (!TurboModuleRegistry.get('RNShare') && !NativeModules.RNShare) return undefined;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const direct = (require('react-native-share') as DirectShare).default;
    return async (uri, app) => {
      // On an iPhone the library can't hand a picture to another app: it opens the app's website
      // or the App Store in its place, with the picture's file name as the text. The phone's own
      // share menu does take a picture to any of them, so that is used there.
      if (Platform.OS !== 'android') return false;
      try {
        if (!(await direct.isPackageInstalled(app.androidPackage)).isInstalled) {
          return false;
        }
        await direct.shareSingle({ social: app.social, url: uri, type: 'image/png' });
        return true;
      } catch {
        return false;
      }
    };
  } catch {
    return undefined;
  }
}

/**
 * Loads the two native pieces, only when asked for and only if this build of
 * the app contains them: a build made before they were added keeps working
 * and shares text.
 */
export function loadImageModules(): ImageModules | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  try {
    if (!TurboModuleRegistry.get('RNViewShot') && !NativeModules.RNViewShot) return null;
    // Required here, not imported at the top, so a build without them never touches them.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const shot = require('react-native-view-shot') as { captureRef: ImageModules['captureRef'] };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sharing = require('expo-sharing') as { shareAsync: ImageModules['shareAsync'] };
    loaded = { captureRef: shot.captureRef, shareAsync: sharing.shareAsync, shareToApp: loadShareToApp() };
  } catch {
    loaded = null;
  }
  return loaded;
}
