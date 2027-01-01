import type { Outlook } from '../world/GarageRoom';

export type TrackId = 'street' | 'island' | 'arena';

export interface Track {
  id: TrackId;
  title: string;
  local: string;
  /** What kind of place it is, in a few words. */
  mood: string;
  facts: string[];
  /** A picture of the track, and how far across it the car sits, in percent. */
  picture: string;
  focus: number;
  /** The view from the garage door, and the light that comes in with it. */
  outlook: Outlook;
}

/** Every track on the start screen, in order. `id` is also the ?scene= value that opens it. */
export const TRACKS: Track[] = [
  {
    id: 'street', title: 'Bayside', local: '湾岸', mood: 'Wet streets, midnight',
    facts: ['1.5 km lap', 'Circuit or sprint', '8 drivers'], picture: 'tracks/bayside.jpg', focus: 38,
    outlook: { picture: 'tracks/bayside-view.jpg', light: 0xc06bff, level: .9, picture_level: 1.6 },
  },
  {
    id: 'island', title: 'Aoba Island', local: '青葉島', mood: 'Hills, coast and a village by day',
    facts: ['5.7 km stage', 'Race or free drive', '4 kinds of weather'], picture: 'tracks/aoba.jpg', focus: 44,
    outlook: { picture: 'tracks/aoba-view.jpg', light: 0xffd9a0, level: 2.2, picture_level: 1.5 },
  },
  {
    id: 'arena', title: 'Harbor Eight', local: '八番埠頭', mood: 'Docks, a high bridge and a warehouse shortcut',
    facts: ['3.0 km lap', 'Race or free drive', '8 drivers'], picture: 'tracks/harbor.jpg', focus: 42,
    outlook: { picture: 'tracks/harbor-view.jpg', light: 0xffa850, level: 1.1, picture_level: 1.6 },
  },
];

export const trackById = (id: string | null) => TRACKS.find(t => t.id === id);
/** The one the quick-switch key goes to. */
export const trackAfter = (id: string) => TRACKS[(TRACKS.findIndex(t => t.id === id) + 1) % TRACKS.length];
