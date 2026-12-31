# Tweaks for jinsb

In jinsb, open **Sources**, tap **+**, and paste this URL.

```
https://raw.githubusercontent.com/m3trika/tweaks-jinsb/main/repo.json
```

When upgrading, switch the old tweaks off and fully quit jinsb. Reopen it and update both packages in **Sources** before starting a new session. Switching a running tweak off and on can reuse the old script.

## Available tweaks

- [Island Offset](source/tweaks/IslandOffset) moves an existing Dynamic Island down in portrait. Start at 40 pt and adjust for the notch. Experimental. It keeps recognized Island backgrounds and controls together. It doesn't enable Dynamic Island on its own.
- [Round Icons](source/tweaks/RoundIcons) rounds Home Screen and folder icons, including supported app transitions. You can adjust the corners, exclude folders or the Dock, and hide shadows. **Reduce glass rim** hides shine effects and trims 1 pt from app icons. Set **Edge trim** to 0 to keep the full artwork.

## Diagnostics

Turn on **Diagnostic logging** in the affected tweak, then reproduce the problem. Open the **jinsb** tab and tap Share to save `jinsb_log.txt`. The file includes older sessions and other app logs. Share only the recent `[IO]` (Island Offset) or `[RI]` (Round Icons) lines.

Logging is off by default. Each tweak writes up to 60 diagnostic lines per activation with timing, view geometry and layout events. Toggle logging off and back on to start a fresh sample.
