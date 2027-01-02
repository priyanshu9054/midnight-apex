import type { Outlook } from '../world/GarageRoom';

export type TrackId = 'street' | 'island' | 'arena' | 'port' | 'pass';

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
    id: 'street', title: 'Bayside', local: '湾岸', mood: 'River tunnel, underground parking and freeway',
    facts: ['3.7 km lap', 'Circuit, sprint or traffic', 'Up to 8 drivers'], picture: 'tracks/bayside.jpg', focus: 38,
    outlook: { picture: 'tracks/bayside-view.jpg', light: 0xc06bff, level: .9, picture_level: 1.6 },
  },
  {
    id: 'island', title: 'Aoba Island', local: '青葉島', mood: 'Hills, coast and a village by day',
    facts: ['5.7 km stage', 'Race or free drive', '4 kinds of weather'], picture: 'tracks/aoba.jpg', focus: 44,
    outlook: { picture: 'tracks/aoba-view.jpg', light: 0xffd9a0, level: 2.2, picture_level: 1.5 },
  },
  {
    id: 'arena', title: 'Harbor Eight', local: '八番埠頭', mood: 'Docks, a high bridge and a warehouse shortcut',
    facts: ['3.0 km lap', 'Race or free drive', 'Up to 8 drivers'], picture: 'tracks/harbor.jpg', focus: 42,
    outlook: { picture: 'tracks/harbor-view.jpg', light: 0xffa850, level: 1.1, picture_level: 1.6 },
  },
  {
    id: 'port', title: 'Terminal 47', local: 'Los Angeles', mood: 'Beat the freight train, or fly over it',
    facts: ['3.4 km lap', 'Circuit or quarter mile', 'Live rail crossing'], picture: 'tracks/port.jpg', focus: 50,
    outlook: { picture: 'tracks/port.jpg', light: 0xffb869, level: 2, picture_level: 1.35 },
  },
  {
    id: 'pass', title: 'Kiri Pass', local: '霧峠', mood: 'Over the mountain by moonlight',
    facts: ['3.8 km', 'Up, over and down', 'No rails in places'], picture: 'tracks/pass.jpg', focus: 50,
    outlook: { picture: 'tracks/pass.jpg', light: 0x8dbaff, level: 1.1, picture_level: 1.7 },
  },
];

export const trackById = (id: string | null) => TRACKS.find(t => t.id === id);
/** The one the quick-switch key goes to. */
export const trackAfter = (id: string) => TRACKS[(TRACKS.findIndex(t => t.id === id) + 1) % TRACKS.length];
