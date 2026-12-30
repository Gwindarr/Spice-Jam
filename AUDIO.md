# Spice Jam audio

As of 2026-12-30. Two lists: every sound in the game now, then the things that are silent but probably shouldn't be.

## 1. Sounds in the game now

There are two kinds of sound:

- **Recorded:** `.ogg` clips from three free Kenney packs (RPG Audio, Impact Sounds, Sci-Fi Sounds), all CC0. Many are played slower or faster than recorded to change their character. "Speed" below is that change: under 1 is slower and deeper, over 1 is faster and higher.
- **Generated:** built in code from noise and simple tones, with no audio file.

Clips are in `assets/audio/kenney/`. The sound list is `createSfxBank()` in `index.html`.

### Movement

| Sound | When it plays | How it was made |
|---|---|---|
| Sand step | Walking, running, crouching or landing on sand | **Generated** in `sand-steps.js`. Low filtered noise for the foot pressing in, then a fluttering hiss for sliding grains. Six variants. |
| Rock step | The same, on rock | **Recorded.** `footstep_concrete_000` to `002` (Impact Sounds), about normal speed for steps, slower for landings. |

### Knife and maula pistol

| Sound | When it plays | How it was made |
|---|---|---|
| Knife draw | Switching to the knife | **Recorded.** `drawKnife1` (RPG Audio). |
| Knife swing | Your swing, or another player's within 30 units, fading with distance | **Recorded.** `knifeSlice` (RPG Audio). |
| Body hit | Your knife or dart hits a player, NPC, dummy or your thumper | **Recorded.** `impactPunch_medium_000` and `001` (Impact Sounds). |
| Maula shot | Firing | **Recorded**, two layers: `laserSmall_001` (Sci-Fi Sounds) at 0.65–0.78 speed, plus `impactPunch_medium_000` at 0.52–0.64 for the kick. |
| Maula reload | Starts with the shot, if you have darts left | **Recorded.** The knife draw clip at 1.3–1.5 speed. |
| Maula ready | Reload finishes | **Recorded.** `footstep_concrete_000` at 1.7–1.9 speed, so it becomes a click. |
| Dart hits rock | Your dart strikes rock | **Recorded.** The three concrete steps at 1.4–1.8 speed. |

### Lasgun and Holtzman explosion

| Sound | When it plays | How it was made |
|---|---|---|
| Lasgun ignition | Beam starts | **Recorded.** `laserLarge_002` (Sci-Fi Sounds). |
| Lasgun hum | While the beam is on; gets darker below 30% charge | **Generated**, lightsaber style. Two buzzy tones (95 and 142 Hz) with a wobble, plus a thin crackle of noise. |
| Holtzman warning | Your beam touches a shield | **Generated.** A whine rising from 400 to 2,800 Hz in 0.2 seconds, with electrical hiss. |
| Holtzman blast | Lasgun and shield explode | **Generated.** Five layers: sub-bass, a distorted low boom, a wash of air, grit, and a rumble lasting nearly five seconds. |

### Shield and thumper

| Sound | When it plays | How it was made |
|---|---|---|
| Shield event | Shield on, off, out of power, blocking a dart, cut by a knife, or collapsing | **Recorded.** One clip, `forceField_003` (Sci-Fi Sounds), at different speeds: about 1.04 for on, 1.2–1.34 for a hit, 0.8–0.86 for off or collapse. |
| Shield hum | Loops while your shield is up | **Recorded.** `forceField_001` (Sci-Fi Sounds). |
| Thumper pulse | Every 0.9 seconds while your thumper runs | **Recorded.** The same `forceField_003` clip at 0.72–0.78 speed. |

### Worm and spice

| Sound | When it plays | How it was made |
|---|---|---|
| Worm warning | The strike circle appears. Full volume within 42 units, silent past about 200 | **Recorded.** `spaceEngineLow_001` (Sci-Fi Sounds) at 0.90–0.96 speed. |
| Worm breach | The worm bursts out, with the same distance fade | **Recorded.** `lowFrequency_explosion_000` (Sci-Fi Sounds) at 0.82–0.90 speed. |
| Worm devour | The worm eats you | **Recorded.** `explosionCrunch_001` (Sci-Fi Sounds) at 0.82–0.92 speed. |
| Spice blow | A rich plume erupts | **Recorded.** The breach explosion at 0.42–0.55 speed, so it is much deeper. |

### Problems with the current sounds

- **No direction.** Nothing pans left or right, so you can't hear where anything is.
- **Some sounds ignore distance.** A Holtzman blast, a spice blow and your own thumper are equally loud next to you or across the map.
- **Shared clips.** Shield and thumper use one clip; so do the worm breach and spice blow. They can be hard to tell apart.
- **Unused files.** `footsteps/footstep00` to `03` were the old sand steps and can be deleted.

## 2. Silent now, but probably should have audio

Ordered by how much I think each would add. These are suggestions; none are built.

### High priority

| Missing sound | Why it matters | Idea |
|---|---|---|
| You take damage | Only a red flash and the word "Hit". An unshielded hit makes no sound for the victim | Dull body thud, sharper for the knife |
| Other players' maula and lasgun | You see their darts and beams but hear nothing; only their knife has sound | Your weapon sounds, faded by distance and panned |
| Worm moving under the sand | It is silent between strikes, even close by. Only radio text says it is coming | Low generated rumble and sand hiss that grows as it nears |
| Riding the worm | Mounting, the whole ride and the leap are all silent | Hook clank on mounting, rushing sand and deep body groans while riding |
| Harvesting spice | Starting, working and finishing are silent | Scraping loop, then a crystal chime when done |
| Desert wind | There is no background sound at all, so quiet moments feel empty | Generated wind, stronger on high ground and softer beside rock |

### Medium priority

| Missing sound | Why it matters | Idea |
|---|---|---|
| Your death by another player | Only text and a fall | Low hit, then the world sound muffles |
| Kill confirmed | Only text and a longer hit marker | Short, low confirming tone |
| Lift belt | The rules treat it as loud to worms, yet it is silent | Humming thrust that weakens as charge drops |
| Hand climbing | Grabbing, climbing and pulling over the top are silent | Hand slaps, cloth and small falling grit |
| Picking up dropped spice | Only a number | Short version of the harvest chime |
| Race moments | Start, eruption countdown, last delivery, final seconds and win or loss are text only | A small set of horn or drum cues |
| Lasgun hits | The beam is silent on both bodies and rock | Sizzle on bodies, crackle on rock |
| Other players' thumpers | You can see them but not hear them | Your thumper pulse, faded by distance |

### Low priority

| Missing sound | Why it matters | Idea |
|---|---|---|
| Maula and lasgun draw | Only the knife has a draw sound | Wood and latch for the maula, power-up tick for the lasgun |
| Empty or refused actions | Empty maula, flat lasgun, low shield battery and a badly placed thumper show only text | Dry click, or a dull failed buzz |
| Lasgun shut-off | The hum just fades | Short power-down |
| Poison | Only the word "Poisoned" | Quiet heartbeat while it lasts |
| Thumper destroyed, eaten or expired | It simply stops | Breaking metal, a gulp, or a wind-down |
| Jump take-off | Only landing has sound | Soft push of sand or scuff of rock |
| Dart hits sand | Only rock impacts have sound. Darts currently pass through sand, so the game would need to detect that hit first | Small puff |
| Other players' footsteps | They move silently | Your step sounds, faded by distance. This gives away position, so it is a gameplay choice |
| Menus, respawn and portal | All silent | Light clicks and a short whoosh |
| Music | There is none | Sparse drone that rises with worm danger |
| Volume and mute | There is no control in the game | One slider and a mute button |

Banking spice is silent too. I left it out because the base and bank are due to be replaced.

### Suggested order

1. Add shared support for distance and left/right panning, because most of the high-priority sounds need it.
2. Add damage taken and other players' weapons.
3. Add the moving worm, riding and wind.
4. Add harvesting, then work down the list.
