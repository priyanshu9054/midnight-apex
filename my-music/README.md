# Your own race music

Drop songs in this folder and reload the game. They replace the game's own two
tracks: one song plays on repeat, several play in a random order. Empty the
folder to get the game's tracks back.

The game evens out the volume. If the first song has a long, quiet introduction,
it starts just before the beat. It plays on every screen, from the track menu on.

Works with mp3, m4a, mp4, aac, ogg, opus, wav, flac and webm. A video file plays
its sound only. The file name is what the game shows as the title.

| Key | |
| --- | --- |
| N | Next song |
| J | Music on or off |
| [ and ] | Music volume |

This works with `npm run dev`. Songs here are ignored by git and left out of
`npm run build`, because sharing a commercial song with the game needs a licence
from whoever owns it.
