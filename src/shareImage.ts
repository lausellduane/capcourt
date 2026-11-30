import type { View } from 'react-native';

/** The native pieces that turn the card into a picture and hand it to other apps. */
export interface ImageModules {
  captureRef: (view: View, options: { format: 'png'; quality: number; result: 'tmpfile' }) => Promise<string>;
  shareAsync: (uri: string, options: { mimeType: string; dialogTitle: string }) => Promise<void>;
  /**
   * Hands the picture straight to one app, skipping the share menu. Absent in
   * a build made before that piece was added. Resolves false if the app isn't
   * installed or wouldn't take it.
   */
  shareToApp?: (uri: string, app: { social: string; androidPackage: string }) => Promise<boolean>;
}

/**
 * On the web there is no picture sharing, and the libraries behind it must
 * not be bundled at all. The phone's version of this file is
 * shareImage.native.ts, which the bundler picks instead on Android and iOS.
 */
export function loadImageModules(): ImageModules | null {
  return null;
}
