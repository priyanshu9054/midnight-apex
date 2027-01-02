# Your own race music

Drop songs in this folder and reload the game. Your songs play first, in a
random order, and the game's own six tracks follow. `N` skips to the next one.

The game evens out the volume. If the first song has a long, quiet introduction,
it starts just before the beat. It plays on every screen, from the track menu on,
and every screen has a button for the next song.

Works with mp3, m4a, mp4, aac, ogg, opus, wav, flac and webm. A video file plays
its sound only. The file name is what the game shows as the title.

| Key | |
| --- | --- |
| N | Next song |
| J | Music on or off |

This works with `npm run dev`. Songs here are ignored by git and left out of
`npm run build`, because sharing a commercial song with the game needs a licence
from whoever owns it.
