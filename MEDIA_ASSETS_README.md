# Original hero portrait assets

Place the seven original hero portraits in this exact folder:

`web/public/heroes/`

Vite serves these files at `/heroes/<filename>.png`. FastAPI also exposes this directory at `/heroes/` so both Expo apps can use the same assets.

| Filename | Hero | Framing |
|---|---|---|
| `tariq_zayn.png` | Magister Tariq Zayn | 1:1 square |
| `elena_reyes.png` | Captain Elena Reyes | 1:1 square |
| `nadia_volkov.png` | Nadia Volkov | 1:1 square |
| `sora_takahashi.png` | Sora Takahashi | 1:1 square |
| `marcus_hale.png` | Director Marcus Hale | 16:9 widescreen |
| `julian_mercer.png` | Julian Mercer (Aegis) | 16:9 widescreen |
| `kaelen_voss.png` | Commander Kaelen Voss | 16:9 widescreen |

Use clear face/upper-body compositions. The web and mobile avatar components crop with `cover`, centered slightly above the midpoint, and show a custom initials hologram when an image is missing. No video clips are required or used by the project.
