SANCTUARY OS — CANONICAL HERO PORTRAITS

Place these exact lowercase PNG filenames in this directory (web/public/heroes/).
The same files are served by Vite at /heroes/<filename>.png and by FastAPI at
/assets/heroes/<filename>.png for Expo Go devices on the local network.

Square portraits (1:1):
- tariq_zayn.png
- elena_reyes.png
- nadia_volkov.png
- sora_takahashi.png

Widescreen portraits (16:9):
- marcus_hale.png
- julian_mercer.png
- kaelen_voss.png

The project archive supplied for this correction pass did not contain portrait PNGs.
Copy your seven original image files into this folder. The apps use centered circular
cover cropping (object-position: center 20% on the web) and display emerald/amber
initials badges only when a file is genuinely missing.
