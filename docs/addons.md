# Addons (protocol v1)

> Draft. It gets a legal review before it is announced anywhere.

Every superstep song needs the player's own copy of the music. Sync looks in the player's music folders and in
files they pick. An **addon** is a small web service, made by anyone, that can suggest other places the music might
be: a file on the addon maker's own server, or a page the player can open (a store, a library).

superstep doesn't list, host, review or recommend addons. Players add one by pasting its address, after a screen that
shows exactly what the addon will see.

## What an addon sees

For each song Sync asks about, an addon gets the song's facts only:

| Field | Example |
|---|---|
| `title` | `"Pulse Garden"` |
| `artist` | `"Kairo Lights"` |
| `album` | `"Afterimage"` or `null` |
| `genre` | `"Electronic"` or `null` |
| `lengthSeconds` | `201` or `null` |
| `videoId` | the id of the song's video on superstep, or `null` |
| `videoUrl` | that video's web address when the site gives one, else `null` |

Never the player's account, name, IP-based identity beyond what any web request carries, files, other songs, or
anything else on their computer.

## Address

An addon's address is `https://…`. The only exception is an addon running on the player's own computer, which may use
`http://127.0.0.1:<port>` or `http://localhost:<port>`. Addresses can't contain a user name, a password, `?` or `#`.

## `GET <address>/manifest.json`

```json
{
  "protocol": 1,
  "kind": "addon",
  "id": "indie.tapes",
  "name": "Indie Tapes",
  "version": "0.6.1",
  "author": "hyperpad",
  "description": "Links to the songs we host ourselves.",
  "provides": ["audio-links", "video-links"],
  "options": [
    { "id": "media", "label": "What to get", "kind": "choice", "default": "audio-and-video",
      "choices": [{ "value": "audio", "label": "Music only" }, { "value": "audio-and-video", "label": "Music and video" }] }
  ]
}
```

- `kind`: always `addon`. A generator says `generator` instead (see `generators.md`), so Sync can tell which section
  an address belongs in. A manifest without it is refused.
- `id`: lower-case letters, digits, `.` and `-`, 2–64 characters.
- `name` and `author`: up to 60 characters. `description`: up to 300 characters.
- `provides`: one or more of `audio-links` (music for a song in the library), `video-links` (with `audio-links`: the
  song's video too), `song-source` (brings a new song to make with a generator; see below), and `song-search` (with
  `audio-links`: finds a few versions of a song by its facts, for the player to pick from; see below).
- `options` (optional): see below.

Sync reads each addon's manifest again every time it starts (only addons that are on). A new version, new options
and new abilities that get only a song's facts (`audio-links`, `video-links`, `song-search`) are used at once, and
the player's option picks carry over where they still fit. An addon that newly provides `song-source` sees what the
player types, so it keeps its old manifest until the player adds it again and agrees on the consent screen.

## Options

An addon may offer up to 8 simple **options**. The player picks them when they install the addon (each starts at its
`default`) and can change them any time on the addon's card in Sync. Sync sends the picks with every request.

- `id`: starts with a lower-case letter, then lower-case letters, digits and `-`, up to 32 characters.
- `label`: a short question, up to 40 characters.
- `kind`: always `choice` (the player picks one from a list).
- `choices`: 2 to 6 of `{ "value", "label" }`. `value`: lower-case letters, digits and `-`, up to 32 characters, each
  different. `label`: up to 40 characters.
- `default`: one of the `value`s.

An option that breaks any of these rules is left out; the rest of the addon still works. Options never ask for
personal data: there is no free text, only choices you list, so don't use them for names, e-mails, passwords or
accounts.

One option means something to Sync itself: `media`. When the player picks `audio` ("Music only"), Sync never
downloads a video from this addon, even if one is sent. Any other value changes nothing on Sync's side: it still uses
only the links the addon returns, and a video only together with music that matched.

## `POST <address>/audio-links`

Request:

```json
{ "protocol": 1, "song": { "title": "Pulse Garden", "artist": "Kairo Lights", "album": null, "genre": "Electronic",
  "lengthSeconds": 201, "videoId": null, "videoUrl": null }, "options": { "media": "audio" } }
```

`options` is there only when the manifest declares options. It has one value for every declared option (the
player's pick, or the default), and only values from that option's `choices`.

Answers:

- `200 { "links": [...] }`. Zero to 10 links, each one of these:
  - `{ "kind": "file-url", "media": "audio", "url": "https://…/pulse-garden.ogg", "label": "Pulse Garden (ogg)", "fileName": "pulse-garden.ogg" }`:
    a music file. Sync downloads it into a temporary folder, then **checks that it is the same version of the song**
    (by its sound) before using it. A file that doesn't match is ignored. Links without `media` are music.
  - `{ "kind": "file-url", "media": "video", "url": "https://…/pulse-garden.mp4", "label": "Video", "fileName": "pulse-garden.mp4" }`:
    the song's video. Sync uses it **only when the music from the same answer matched**, because the two then come
    from one upload and share its timing. The video plays behind the steps from the music's first moment. It must
    already play in StepMania 5: H.264 (Main profile, 8-bit, `yuv420p`) at most 854×480, `.mp4`, no sound track
    needed. Sync copies it as it is and never converts it.
  - `{ "kind": "open-page", "url": "https://…", "label": "Buy on Example Store" }`: a page Sync shows as a button. The
    player opens it themselves; Sync never follows it.
  - Optionally, `"error": "One short sentence"`. It is shown on the song when there are no links.
- `202 { "retryAfterSeconds": 5 }`: still working (for example, preparing the file). Sync asks again after that
  many seconds, between 1 and 600. An addon that provides videos should answer `200` only once both files are
  ready; otherwise Sync takes the music alone.
- Any other status counts as "not answering". So does a timeout (20 s) or an answer over 64 KB. The song simply waits,
  and the player can pick a file meanwhile.

Links must follow the same rule as addresses: `https`, or `http` only to the player's own computer. Page links must
be `https`. Sync drops any link that breaks these rules.

## Song sources: `provides: ["song-source"]`

A song source brings a song that isn't in the library yet, so the player can make it with a generator. Sync's
**Make a song** page draws it from the addon's `inputs`: an addon never brings its own screens or code. A `link` input
joins the one **Links** tab, which every link addon that is on shares; `search` inputs get a tab of the addon's own.

In the manifest:

```json
"inputs": [
  { "id": "link", "kind": "link", "label": "Clip link", "placeholder": "https://clips.example/watch?v=…",
    "sites": ["clips.example", "media.example.org"] }
]
```

- 1 to 3 inputs. `id`: as for option ids. `label`: up to 40 characters. `placeholder` (optional): up to 80.
- `kind`: `link` (a web address; Sync accepts only `https` links, up to 2000 characters, on the listed `sites` or
  their subdomains) or `search` (free text, up to 200 characters, such as a title or an artist).
- `sites`: 1 to 10 domain names such as `clips.example` (not bare `com`, not an IP address). An input with a broken site
  list is left out; an addon whose inputs are all left out is refused.
- The player fills in at least one input; empty ones are left out of the request, and every filled one is checked
  before Sync calls the addon. The addon sees what the player typed, and Sync's consent screen says so.
- The tabs are My files, My music folders, Links, then one per addon with `search` inputs, in the order the player
  added them. Links is there while at least one link addon is on; an addon's own tab, while that addon is on. All of
  them are in the desktop app only. The website's Make a song keeps its own sources, except for links it hands to Sync
  (see "Links from the website" below).
- Links has one field, "Song link", whatever the addons call theirs. Under it Sync names the sites of every link
  addon that is on, each once ("Works with clips.example, media.example.org and reels.example links."). A link from
  any other site gets "That site isn't allowed here." under the field and is never sent.
- A link goes to the first link addon that is on, in the player's order, whose `sites` take the link's host (or a
  subdomain of one). That addon gets it in its own `link` input; the request is the same as from its own field.
- An addon with both kinds of inputs is in both places: its `link` input in Links, its `search` inputs in its tab.

### `POST <address>/song-source`

```json
{ "protocol": 1, "inputs": { "link": "https://clips.example/watch?v=abc123" }, "options": { "media": "audio-and-video" } }
```

Answers:

- `200 { "song": { "title", "artist", "album", "genre", "lengthSeconds", "videoId" }, "links": [...] }`: the song
  it found (`title` and `artist` are needed; the rest may be `null`) and its files, as `file-url` links like those of
  `/audio-links`: one music file, and a video if the addon provides videos. Sync shows the song so the player can
  check it, then sends the music (and the video, if the generator wants it) to the generator; the video from the same
  answer plays behind the steps.
- `200 { "choices": [{ "song": {…}, "links": [...] }, …] }`: a few songs for the player to pick from (for a search,
  or versions of one song), best first, each a `song` with its `links` as above. Sync keeps the first 10 and drops
  any it can't use; the player picks one, then checks it ("Is this the song?"). An empty `choices` with an `error` is
  "nothing found"; choices that are all unusable count as not answering.
- `202 { "retryAfterSeconds": 5 }`: still working, as for `/audio-links`.
- `200 { "error": "One short sentence" }`: nothing found for this input.

The same limits as `/audio-links` apply: an answer within 20 seconds and under 64 KB; Sync keeps asking after `202`
for up to 3 minutes, long enough to download a song's music and its video. Facts are trimmed to 200 characters; a `lengthSeconds` outside 0-3600 or a `videoId` that
isn't 11 characters becomes `null`. The first music link is used; `open-page` links are ignored here. An answer with a
`song` is used even if it also has an `error`; one with neither counts as not answering. A video needs no
`video-links` in `provides`, and the `media` option "Music only" drops it, as for `/audio-links`.

There is nothing to compare a new song with, so Sync trusts the files a song source returns; the player chose the
addon.

Sync keeps which addon found the music, and the link the player typed (none for a search), with the made song, for
"How it was made". It keeps them on the player's computer only and doesn't send them to superstep. Sync never
reads anything out of the link itself: the song's facts, `videoId` among them, come only from the addon's answer.

### Links from the website

While Sync runs and is signed in, the website's Make page can take a link too, for a link addon that is on. The website
hands the link to Sync on the player's computer, and Sync asks the addon exactly as its own tab does: the same
`/song-source` request, after the same check against the input's `sites`. An addon's song source needs nothing new
for this.

- Sync tells the website which link addons are on: each one's `id`, `name`, and its first `link` input's `label`,
  `placeholder` and `sites`. It sends nothing else about the addons, and nothing about the computer but its name.
- It sends back what the addon found: title, artist, length, the declared site the link is on, and the video id when
  the addon gives both the id and the video file. The website never gets the addon's address or its file links.
- When the player picks the song, Sync gets its music file on this computer and uploads that file alone, as ogg, mp3,
  m4a or wav (anything else as WAV). It keeps which addon found the music, and the link, by the website's song id.
- While the addon answers `202`, Sync keeps asking it as its own tab does, for up to 3 minutes, and tells the website
  every 5 seconds that it is still working, so the find stays open. An addon that gives no answer at all for 18
  seconds, or is still working after 3 minutes, gets nothing sent back for it: the website says it isn't answering.
- "Into my game" on the website puts a song that is already in the player's library into their game now. Sync runs a
  sync, which asks the addons for the song's music and video with `/audio-links`, as for any library song, and syncs
  again while an addon answers `202`. Then it tells the website whether the music reached the game, or why not.
- When a player adds a song's video link on the website, Sync can check it first. The link addon gets that video's
  music with `/audio-links` (the song's facts, with the video's id), as for any song. Sync compares it with the song's
  fingerprint on the player's computer: the middle of the song must be in it, and its length within 10 seconds of the
  song's. Nothing is installed or uploaded; the website hears only that it matched, that it is different, or why the
  check failed.

#### Songs picked on the website

A player can also pick a song on the website (its title, artist, album and length) and ask their own addons for its
music. This needs nothing new from an addon: it is a normal `/audio-links` request.

- The addon gets only the song's facts: `title`, `artist`, `album` and `lengthSeconds`, with `genre`, `videoId` and
  `videoUrl` all `null`, and the addon's options as for any song. Nothing else about the song or the website.
- An addon may search for the music by those facts, wherever it looks for music. It answers as for any song: a
  music file, `202` while it works, or an `error` sentence.
- Sync asks each addon that is on and provides `audio-links`, in the player's order, and the first music file it
  can download and read wins. Video links are ignored here: the website keeps the song's own video.
- Sync tells the website only that it found the song and the music's length, or the first addon's `error` sentence.
  The file stays on the player's computer until they say it is the song; then Sync uploads that music file alone, as
  for a link. If the file is gone by then, Sync asks the same addon again with the same facts.
- Sync tells the website whether it can do this (an addon that provides `audio-links` is on), never which addons.
- An addon that provides `song-search` can do more: it finds the song's video versions, and the player picks one on the
  website. Its music then comes from that same version. See "Song search" below.

## Song search: `provides: ["song-search"]`

A song search finds a few versions of a song by its facts, for the player to pick from. The player picks a song on the
website's Make page; Sync asks its song-search addons for versions of it, and the website shows them in the song's video
section. The version the player chooses is used for both the song's video and its music.

An addon that provides `song-search` must also provide `audio-links`, because the music of the chosen version comes
through `/audio-links`. Without `audio-links`, Sync ignores `song-search` and says so on the addon's card; the
addon's other abilities still work.

### `POST <address>/song-search`

Request:

```json
{ "protocol": 1, "song": { "title": "Pulse Garden", "artist": "Kairo Lights", "album": "Afterimage", "lengthSeconds": 201 },
  "options": { "media": "audio-and-video" } }
```

`options` works as for `/audio-links`. `album` and `lengthSeconds` may be `null`. The addon gets nothing else about the
song, the player or the website.

Answers:

- `200 { "choices": [ … ] }`: zero to 10 versions, best first. Each one:

  ```json
  { "title": "Kairo Lights - Pulse Garden (Official Video)", "channel": "Kairo Lights", "lengthSeconds": 203,
    "videoId": "abc123DEF45", "pageUrl": "https://clips.example/watch?v=abc123DEF45",
    "thumbnailUrl": "https://img.clips.example/abc123DEF45.jpg", "isOfficial": true }
  ```

  - `title`: needed, up to 200 characters. `channel`: who uploaded it, up to 100 characters, or `null`.
  - `lengthSeconds`: needed, 1 to 3600. Sync rounds it to whole seconds.
  - `videoId`: needed, 11 characters of letters, digits, `-` and `_`. That is the shape of the website's song video ids.
  - `pageUrl`: needed, an `https` page where the player can watch it, up to 2000 characters.
  - `thumbnailUrl`: an `https` picture of it, up to 2000 characters, or `null`.
  - `isOfficial`: `true` when the artist or their label uploaded it. Anything else counts as `false`.

  Sync drops a version that breaks a rule, and a second version with the same `videoId`. It keeps the first 5 it can
  use. Text is put on one line, and characters that hide or reorder text become spaces.
- `200 { "choices": [], "error": "One short sentence" }` or `200 { "error": "One short sentence" }`: nothing found.
  Versions that are all broken count as nothing found too.
- `202 { "retryAfterSeconds": 5 }`: still working, as for `/audio-links`.
- Any other status, an answer with neither `choices` nor `error`, a timeout (20 s) or an answer over 64 KB counts as
  not answering.

Sync keeps asking after `202` for up to 3 minutes, and tells the website every 5 seconds that it is still working.

- Sync asks each addon that is on and provides `song-search` (and `audio-links`), in the player's order. The first one
  with at least one usable version wins, and the next ones aren't asked.
- When none has a usable version, the website gets the first addon's `error` sentence (up to 140 characters), or no
  sentence.
- The website gets the versions' own fields as listed above, after Sync's checks. It never gets the addon's name, id or
  address. Sync remembers which addon found the versions, on the player's computer only.

### The music of the chosen version

When the player uses a version, Sync gets its music with the normal `/audio-links` request: the song's facts, with
`videoId` set to the version's `videoId`, `videoUrl` set to its `pageUrl`, and `genre` `null`.

```json
{ "protocol": 1, "song": { "title": "Pulse Garden", "artist": "Kairo Lights", "album": "Afterimage", "genre": null,
  "lengthSeconds": 201, "videoId": "abc123DEF45", "videoUrl": "https://clips.example/watch?v=abc123DEF45" } }
```

- The addon answers as for any song: a music file, and a video file if it provides `video-links`, `202` while it
  works, or an `error` sentence.
- Sync takes the first music file it can download and read, as for a song source. There is no sound check here, since
  the song has no fingerprint yet. It uploads that music file alone to the website, as for a link.
- Sync asks the addon that found the version. If Sync no longer knows which one it was (it restarted), it asks each
  song-search addon that is on, in the player's order, with the same facts and video.
- Later, when the song goes into the game, its video id is the addon's own choice, so the normal `/audio-links` request
  gets the game's video from the addon that found it.

## A minimal addon (Node)

```js
import { createServer } from 'node:http';

const manifest = { protocol: 1, kind: 'addon', id: 'example.hosted', name: 'Example hosted songs', version: '1.0.0',
  author: 'you', description: 'Songs we host ourselves.', provides: ['audio-links'] };
const filesByTitle = new Map([['pulse garden', 'https://files.example.org/pulse-garden.ogg']]);

createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/manifest.json') return sendJson(response, 200, manifest);
  if (request.method !== 'POST' || request.url !== '/audio-links') return sendJson(response, 404, {});
  let body = '';
  request.on('data', (chunk) => { body += chunk; });
  request.on('end', () => {
    const { song } = JSON.parse(body);
    const url = filesByTitle.get(song.title.toLowerCase());
    sendJson(response, 200, { links: url ? [{ kind: 'file-url', url, label: song.title, fileName: null }] : [] });
  });
}).listen(8080);

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(value));
}
```

## A program on the player's computer

An addon or generator at `http://127.0.0.1:<port>` or `http://localhost:<port>` is a program the player runs. In the
desktop app the player can give its **start command** when adding it (for example `C:/addons/my-addon/start.cmd`):
Sync then starts the program when it needs it, waits for its manifest, and stops it after 10 minutes without a request.
Sync only ever runs the command the player typed, never one an addon or generator suggests, and asks the player to
allow it in the app's own dialog before running it for the first time. It runs through the system's shell, in the
folder of the program the command names. The website can't start programs: there, the player starts it themselves.

## Rules for addon makers

- Only offer files you have the right to share.
- Don't ask players for passwords, and don't track them.
