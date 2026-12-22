import { isAppleMobile } from '../ui/deliverFile';
import { isStandaloneHeadset } from '../viewer3d/xr/vrSupport';

type Device = Parameters<typeof isAppleMobile>[0];

/**
 * Phones, tablets and standalone headsets: little graphics memory, no Ultra and no path-traced photo.
 * A PC with a touch screen is not one of them (its main pointer is still the mouse or touchpad).
 */
export function isHandheldDevice(device: Device, coarsePointer: boolean): boolean {
  return coarsePointer || isStandaloneHeadset(device.userAgent) || isAppleMobile(device) || /Android|Mobi/i.test(device.userAgent);
}

/** Whether this browser runs on such a device. */
export const isHandheld = (): boolean => isHandheldDevice(navigator, window.matchMedia('(pointer: coarse)').matches);
